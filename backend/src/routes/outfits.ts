import { Router } from 'express';
import { z } from 'zod';
import { getCurrentUser } from '../lib/currentUser.js';
import { asyncHandler, HttpError, notFound } from '../lib/http.js';
import { prisma } from '../lib/prisma.js';
import { serializeOutfits } from '../lib/serializers.js';
import { signGarmentPhotos } from '../lib/wardrobeStorage.js';
import { dayFrom, parseDate } from '../lib/dates.js';

export const outfitsRouter = Router();

const withItems = { outfitItems: { include: { item: true } } } as const;


outfitsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const user = await getCurrentUser(req);
    const outfits = await prisma.outfit.findMany({
      where: { userId: user.id },
      include: withItems,
      orderBy: { forDate: 'desc' },
    });
    res.json(await serializeOutfits(outfits, signGarmentPhotos));
  }),
);

/**
 * The Mirror screen's hero. Falls back to the most recent outfit on or before
 * today so a demo never renders an empty hero just because the date rolled over.
 */
outfitsRouter.get(
  '/today',
  asyncHandler(async (req, res) => {
    const user = await getCurrentUser(req);
    // Only today's look. An older one shown as "today" misleads; none is a valid answer.
    const outfit = await prisma.outfit.findFirst({
      where: { userId: user.id, forDate: dayFrom(req.query.date) },
      include: withItems,
    });
    res.set('Cache-Control', 'no-store').json(outfit ? (await serializeOutfits([outfit], signGarmentPhotos))[0] : null);
  }),
);

outfitsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const user = await getCurrentUser(req);
    const outfit = await prisma.outfit.findFirst({
      where: { id: req.params.id, userId: user.id },
      include: withItems,
    });
    if (!outfit) throw notFound('Outfit');
    res.json((await serializeOutfits([outfit], signGarmentPhotos))[0]);
  }),
);

const createSchema = z.object({
  headline: z.string().min(1),
  subhead: z.string().nullable().optional(),
  occasion: z.string().nullable().optional(),
  reasoning: z.array(z.string()).optional(),
  date: z.string(),
  itemIds: z.array(z.string()).default([]),
});

outfitsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, 'Invalid body', parsed.error.flatten());

    const user = await getCurrentUser(req);
    const { date, itemIds: requested, ...rest } = parsed.data;
    const itemIds = [...new Set(requested)];

    // Reject item ids belonging to another user rather than silently dropping them.
    if (itemIds.length) {
      const owned = await prisma.wardrobeItem.count({
        where: { id: { in: itemIds }, userId: user.id },
      });
      if (owned !== itemIds.length) throw new HttpError(400, 'One or more itemIds are invalid');
    }

    // One outfit per day (@@unique([userId, forDate])): saving a day's look replaces it,
    // and a plan already on that day keeps pointing at the new look.
    const forDate = parseDate(date);
    const outfit = await prisma.$transaction(async (tx) => {
      await tx.outfit.deleteMany({ where: { userId: user.id, forDate } });
      const created = await tx.outfit.create({
        data: {
          ...rest,
          reasoning: rest.reasoning ?? [],
          forDate,
          userId: user.id,
          outfitItems: { create: itemIds.map((id, position) => ({ itemId: id, position })) },
        },
        include: withItems,
      });
      await tx.plannedDay.updateMany({
        where: { userId: user.id, date: forDate },
        data: { outfitId: created.id },
      });
      return created;
    });

    res.status(201).json((await serializeOutfits([outfit], signGarmentPhotos))[0]);
  }),
);

outfitsRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const user = await getCurrentUser(req);
    const existing = await prisma.outfit.findFirst({
      where: { id: req.params.id, userId: user.id },
      select: { id: true },
    });
    if (!existing) throw notFound('Outfit');
    await prisma.outfit.delete({ where: { id: existing.id } });
    res.status(204).end();
  }),
);

export { parseDate };
