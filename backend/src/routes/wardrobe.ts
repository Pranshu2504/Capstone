import { Router, type Request } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { getCurrentUser } from '../lib/currentUser.js';
import { charge, mayUse } from '../lib/limits.js';
import { asyncHandler, HttpError, notFound } from '../lib/http.js';
import { prisma } from '../lib/prisma.js';
import { serializeItems } from '../lib/serializers.js';
import {
  deleteGarmentPhoto,
  readGarmentPhoto,
  signGarmentPhotos,
  storeGarment,
  uploadGarmentPhoto,
} from '../lib/wardrobeStorage.js';
import { cleanBackground } from '../lib/background.js';
import { canExtract, extractGarment } from '../services/garmentExtract.js';
import { analyseGarmentPhoto, guessFromText } from '../services/garmentVision.js';
import { fetchImage, findImages } from '../lib/linkImport.js';
import { brandFromText, sizeFromText } from '../fit/size.js';

export const wardrobeRouter = Router();

/** Garment photos are held in memory just long enough to forward to storage. */
const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 8 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('image/')) return cb(null, true);
    cb(new Error(`Expected an image, received ${file.mimetype}.`));
  },
});

const text = (max: number) => z.string().trim().min(1).max(max);
const tags = z.array(z.string().trim().min(1).max(40)).max(20);

const createSchema = z.object({
  name: text(80),
  category: text(40),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'color must be a hex like #1D314E'),
  colorName: text(40),
  fabric: text(40),
  timesWorn: z.number().int().min(0).optional(),
  lastWorn: z.coerce.date().nullable().optional(),
  occasions: tags.optional(),
  dustOff: z.boolean().optional(),
  image: z.string().nullable().optional(),
  // Details the vision pass fills in; editable by hand from the garment screen.
  description: z.string().trim().max(500).nullable().optional(),
  styleTags: tags.optional(),
  pattern: z.string().trim().max(40).nullable().optional(),
  seasons: tags.optional(),
  formality: z.number().int().min(1).max(5).nullable().optional(),
  sizeLabel: z.string().trim().max(24).nullable().optional(),
  brand: z.string().trim().max(40).nullable().optional(),
  status: z.enum(['available', 'laundry', 'away']).optional(),
});

const updateSchema = createSchema.partial();

const listQuerySchema = z.object({
  category: z.string().optional(),
  occasion: z.string().optional(),
  dustOff: z.enum(['true', 'false']).optional(),
});

wardrobeRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = listQuerySchema.safeParse(req.query);
    if (!query.success) throw new HttpError(400, 'Invalid query', query.error.flatten());

    const user = await getCurrentUser(req);
    const { category, occasion, dustOff } = query.data;

    const items = await prisma.wardrobeItem.findMany({
      where: {
        userId: user.id,
        ...(category ? { category } : {}),
        ...(occasion ? { occasions: { has: occasion } } : {}),
        ...(dustOff ? { dustOff: dustOff === 'true' } : {}),
      },
      orderBy: [{ category: 'asc' }, { createdAt: 'asc' }],
    });

    res.json(await serializeItems(items, signGarmentPhotos));
  }),
);

// Category counts drive the Wardrobe grid tiles.
wardrobeRouter.get(
  '/categories',
  asyncHandler(async (req, res) => {
    const user = await getCurrentUser(req);
    const grouped = await prisma.wardrobeItem.groupBy({
      by: ['category'],
      where: { userId: user.id },
      _count: { _all: true },
      orderBy: { category: 'asc' },
    });
    res.json(grouped.map((g) => ({ category: g.category, count: g._count._all })));
  }),
);

const linkSchema = z.string().trim().min(8).max(900_000);

/** Step 1 of importing from a link: the photos found behind it. Saves nothing. */
wardrobeRouter.post(
  '/import-link/preview',
  asyncHandler(async (req, res) => {
    const parsed = z.object({ url: linkSchema }).safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'Send the link as { url }.');
    await charge(req, 'fetch');
    res.json(await findImages(parsed.data.url));
  }),
);

/**
 * Step 2: adds one garment. `imageUrl` is the photo the person picked; without
 * it the link's best photo is used. The photo is stored like an upload and run
 * through the same vision pass.
 * Registered before '/:id' so "import-link" is never taken for an id.
 */
wardrobeRouter.post(
  '/import-link',
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        url: linkSchema.optional(),
        imageUrl: linkSchema.optional(),
        title: z.string().max(120).nullish(),
        sizeLabel: z.string().trim().max(24).nullish(),
        brand: z.string().trim().max(40).nullish(),
      })
      .refine((v) => v.url || v.imageUrl)
      .safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'Send the link as { url }.');
    const user = await getCurrentUser(req);

    let { imageUrl, title } = parsed.data;
    let pageBrand: string | null = null;
    let source = parsed.data.url ?? imageUrl!;
    if (!imageUrl) {
      const found = await findImages(parsed.data.url!);
      imageUrl = found.images[0].url;
      title ??= found.title ?? found.images[0].title;
      source = found.pageUrl;
      pageBrand = found.brand;
    }
    const photo = await fetchImage(imageUrl);
    await charge(req, 'fetch');
    const readPhoto = await mayUse(req, 'vision');

    const [stored, { analysis, analysed }] = await Promise.all([
      storeGarment({ userId: user.id, buffer: photo.image, mimeType: photo.mimeType }),
      analyseGarmentPhoto(photo.image.toString('base64'), photo.mimeType, readPhoto),
    ]);
    // Without the vision pass, the page's own words beat a blank "Tops / Unsorted".
    const details = analysed ? analysis : { ...analysis, ...guessFromText(title) };
    const item = await prisma.wardrobeItem.create({
      data: {
        userId: user.id,
        ...stored,
        name: details.name,
        category: details.category,
        color: details.color,
        colorName: details.colorName,
        fabric: details.fabric,
        // Said by the person, then by the link, then read off the photo. Never guessed.
        sizeLabel: parsed.data.sizeLabel || sizeFromText(parsed.data.url, title) || analysis.sizeLabel || null,
        brand: parsed.data.brand || pageBrand || brandFromText(title) || analysis.brand || null,
        pattern: details.pattern,
        occasions: details.occasions,
        styleTags: details.styleTags,
        seasons: details.seasons,
        formality: details.formality,
        description: details.description,
      },
    });
    const [serialized] = await serializeItems([item], signGarmentPhotos);
    res.status(201).json({ ...serialized, source: source.slice(0, 500), analysed });
  }),
);

/** Laundry day done: everything in the wash is wearable again. */
wardrobeRouter.post(
  '/laundry/done',
  asyncHandler(async (req, res) => {
    const user = await getCurrentUser(req);
    const { count } = await prisma.wardrobeItem.updateMany({ where: { userId: user.id, status: 'laundry' }, data: { status: 'available' } });
    res.json({ returned: count });
  }),
);

wardrobeRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const user = await getCurrentUser(req);
    const item = await prisma.wardrobeItem.findFirst({
      where: { id: req.params.id, userId: user.id },
    });
    if (!item) throw notFound('Wardrobe item');
    const [serialized] = await serializeItems([item], signGarmentPhotos);
    res.json(serialized);
  }),
);

wardrobeRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, 'Invalid body', parsed.error.flatten());

    const user = await getCurrentUser(req);
    const item = await prisma.wardrobeItem.create({
      data: {
        ...parsed.data,
        occasions: parsed.data.occasions ?? [],
        userId: user.id,
      },
    });
    res.status(201).json((await serializeItems([item], signGarmentPhotos))[0]);
  }),
);

/**
 * Switches a piece between its cleaned and original photo. `clean: true` leaves
 * only the garment: someone wearing it is removed along with the background.
 */
wardrobeRouter.post(
  '/:id/background',
  asyncHandler(async (req, res) => {
    const parsed = z.object({ clean: z.boolean() }).safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'Send { clean }.');
    const user = await getCurrentUser(req);
    const item = await prisma.wardrobeItem.findFirst({ where: { id: req.params.id, userId: user.id } });
    if (!item) throw notFound('Wardrobe item');
    let next = item;
    if (!parsed.data.clean && item.originalImagePath) {
      next = await prisma.wardrobeItem.update({ where: { id: item.id }, data: { imagePath: item.originalImagePath, originalImagePath: null } });
      await deleteGarmentPhoto(item.imagePath);
    } else if (parsed.data.clean && !item.originalImagePath) {
      await charge(req, 'fetch');
      const bytes = item.imagePath ? await readGarmentPhoto(item.imagePath) : null;
      if (!bytes) throw new HttpError(422, 'This piece has no photo to work on.');
      const cleaned = await garmentOnly(req, bytes, item);
      const imagePath = await uploadGarmentPhoto({ userId: user.id, buffer: cleaned, mimeType: 'image/jpeg' });
      next = await prisma.wardrobeItem.update({ where: { id: item.id }, data: { imagePath, originalImagePath: item.imagePath } });
    }
    res.json((await serializeItems([next], signGarmentPhotos))[0]);
  }),
);

const UNCLEAN = "This background can't be removed cleanly. A photo against a plain, light wall or sheet works best.";

/**
 * The photo with only the garment left. A piece photographed on its own against
 * a plain wall is cleaned here for free; a worn one, or a busy background, needs
 * the paid cut-out.
 */
async function garmentOnly(req: Request, photo: Buffer, item: { name: string; colorName: string; category: string }): Promise<Buffer> {
  const plain = () => cleanBackground(photo).catch(() => null);
  if (!canExtract) {
    const cleaned = await plain();
    if (!cleaned) throw new HttpError(422, UNCLEAN);
    return cleaned;
  }
  // Free cleaning keeps whoever is wearing the piece, so first find out if anyone is.
  const { analysis, analysed } = await analyseGarmentPhoto(photo.toString('base64'), sniff(photo), await mayUse(req, 'vision'));
  if (analysed && !analysis.worn) {
    const cleaned = await plain();
    if (cleaned) return cleaned;
  }
  await charge(req, 'extract');
  const cut = await extractGarment(photo, item, 60_000);
  if (!cut) throw new HttpError(502, "Couldn't cut the garment out just now. Try again in a minute.");
  return cut;
}

const sniff = (b: Buffer) => (b[0] === 0x89 ? 'image/png' : b.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : 'image/jpeg');

wardrobeRouter.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, 'Invalid body', parsed.error.flatten());

    const user = await getCurrentUser(req);
    const existing = await prisma.wardrobeItem.findFirst({
      where: { id: req.params.id, userId: user.id },
      select: { id: true, sizeLabel: true },
    });
    if (!existing) throw notFound('Wardrobe item');

    // A different size is a different fit: what they said about the old one no longer applies.
    const resized = parsed.data.sizeLabel !== undefined && parsed.data.sizeLabel !== existing.sizeLabel;
    const item = await prisma.wardrobeItem.update({
      where: { id: existing.id },
      data: { ...parsed.data, ...(resized ? { fitFeedback: null } : {}) },
    });
    res.json((await serializeItems([item], signGarmentPhotos))[0]);
  }),
);

// Bumps wear count — used by "wore this today" in the Mirror screen.
wardrobeRouter.post(
  '/:id/wear',
  asyncHandler(async (req, res) => {
    const user = await getCurrentUser(req);
    const existing = await prisma.wardrobeItem.findFirst({
      where: { id: req.params.id, userId: user.id },
      select: { id: true },
    });
    if (!existing) throw notFound('Wardrobe item');

    const item = await prisma.wardrobeItem.update({
      where: { id: existing.id },
      data: { timesWorn: { increment: 1 }, lastWorn: new Date(), dustOff: false },
    });
    res.json((await serializeItems([item], signGarmentPhotos))[0]);
  }),
);

wardrobeRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const user = await getCurrentUser(req);
    const existing = await prisma.wardrobeItem.findFirst({
      where: { id: req.params.id, userId: user.id },
      select: { id: true, imagePath: true, originalImagePath: true },
    });
    if (!existing) throw notFound('Wardrobe item');

    await prisma.wardrobeItem.delete({ where: { id: existing.id } });
    // Best-effort: a surviving object is wasted storage, not a broken response.
    await deleteGarmentPhoto(existing.imagePath);
    await deleteGarmentPhoto(existing.originalImagePath);
    res.status(204).end();
  }),
);

/**
 * Uploads one or more garment photos and turns each into a wardrobe item.
 *
 * Each photo is stored privately and read once by the vision pass so the
 * stylist can later reason over text alone. A photo of someone wearing the
 * piece is also cut out to the garment alone (see garmentExtract.ts). A photo the model cannot parse
 * still becomes an item — just an unlabelled one the user can correct.
 */
wardrobeRouter.post(
  '/upload',
  photoUpload.array('photos', 8),
  asyncHandler(async (req, res) => {
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (!files.length) throw new HttpError(400, 'Attach at least one photo as "photos".');

    const user = await getCurrentUser(req);

    /*
     * Two levels of concurrency, because a strict loop made an eight-photo
     * batch take as long as eight uploads plus eight vision calls end to end.
     *
     * Within a photo: the storage upload and the vision pass both only need
     * the buffer, so waiting for one before starting the other bought nothing.
     *
     * Across photos: a bounded pool rather than Promise.all — firing every
     * vision call at once is the quickest way to trip the model's per-minute
     * limit, which degrades the whole batch to unlabelled placeholders.
     */
    const MAX_IN_FLIGHT = 4;
    // Out of readings for today: the photos are still saved, just without details.
    const readPhotos = await mayUse(req, 'vision', files.length);
    const created: Awaited<ReturnType<typeof prisma.wardrobeItem.create>>[] = new Array(files.length);
    let next = 0;

    // The app gives up on an upload after two minutes and sends it again, so
    // no new cut-out starts once this one has been running for a while.
    const startedBy = Date.now() + 60_000;

    const worker = async (): Promise<void> => {
      for (let i = next++; i < files.length; i = next++) {
        const file = files[i];

        const { analysis } = await analyseGarmentPhoto(file.buffer.toString('base64'), file.mimetype, readPhotos);
        const cutOut =
          analysis.worn && canExtract && Date.now() < startedBy && (await mayUse(req, 'extract'))
            ? await extractGarment(file.buffer, analysis)
            : null;
        const stored = await storeGarment({ userId: user.id, buffer: file.buffer, mimeType: file.mimetype, cutOut });

        // Indexed rather than pushed so the response keeps the order the
        // photos were picked in, whichever worker finishes first.
        created[i] = await prisma.wardrobeItem.create({
          data: {
            userId: user.id,
            ...stored,
            name: analysis.name,
            category: analysis.category,
            color: analysis.color,
            colorName: analysis.colorName,
            fabric: analysis.fabric,
            sizeLabel: analysis.sizeLabel || null,
            brand: analysis.brand || null,
            pattern: analysis.pattern,
            occasions: analysis.occasions,
            styleTags: analysis.styleTags,
            seasons: analysis.seasons,
            formality: analysis.formality,
            description: analysis.description,
          },
        });
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(MAX_IN_FLIGHT, files.length) }, () => worker()),
    );

    res.status(201).json(await serializeItems(created, signGarmentPhotos));
  }),
);
