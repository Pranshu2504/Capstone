import { Router } from 'express';
import { z } from 'zod';

import { getCurrentUser } from '../lib/currentUser.js';
import { mayUse } from '../lib/limits.js';
import { dayFrom, todayUTC } from '../lib/dates.js';
import { isStylistConfigured } from '../lib/claude.js';
import { asyncHandler, HttpError, notFound } from '../lib/http.js';
import { prisma } from '../lib/prisma.js';
import { serializeItem, serializeOutfit } from '../lib/serializers.js';
import { signGarmentPhotos } from '../lib/wardrobeStorage.js';
import { askStylist } from '../recommender/ask.js';
import { buildContext, occasionFromText, recommend, type HistoryOutfit, type Prefs } from '../recommender/index.js';
import { STYLIST_QUESTIONS } from '../services/stylistQuestions.js';

export const recommendRouter = Router();

/** The client renders whatever this returns, so the two never drift apart. */
recommendRouter.get('/questions', (_req, res) => {
  res.json({ questions: STYLIST_QUESTIONS, aiEnabled: isStylistConfigured });
});

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const DAY_MS = 86_400_000;
const weatherSchema = z.object({ tempC: z.number().optional(), summary: z.string().optional() }).optional();

/**
 * Everything the recommender learns from: the wardrobe, the last ~40 day
 * outfits with their yes/no verdicts, likes and passes given anywhere else
 * (LookReaction), friends' verdicts on shared looks, and the day's plan.
 */
async function loadSignals(userId: string, date: Date) {
  const [items, past, plan] = await Promise.all([
    // Only what can actually be worn: nothing in the wash or lent out.
    prisma.wardrobeItem.findMany({ where: { userId, status: 'available' } }),
    prisma.outfit.findMany({
      where: { userId },
      orderBy: [{ forDate: 'desc' }, { createdAt: 'desc' }],
      take: 40,
      select: { forDate: true, liked: true, outfitItems: { select: { itemId: true } } },
    }),
    prisma.plannedDay.findFirst({ where: { userId, date }, select: { label: true } }),
  ]);
  const [reactions, shares] = await Promise.all([
    prisma.lookReaction.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 60,
      select: { itemIds: true, liked: true, createdAt: true },
    }),
    prisma.lookShare.findMany({
      where: { userId, opinions: { some: {} } },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { itemIds: true, createdAt: true, opinions: { select: { verdict: true } } },
    }),
  ]);
  const history: HistoryOutfit[] = [
    ...past.map((o) => ({ itemIds: o.outfitItems.map((oi) => oi.itemId), liked: o.liked, date: o.forDate })),
    ...reactions.map((r) => ({ itemIds: r.itemIds, liked: r.liked, date: r.createdAt })),
    ...shares.map((sh) => ({ itemIds: sh.itemIds, liked: friendsVerdict(sh.opinions), date: sh.createdAt })),
  ];
  return { items, history, plan: plan?.label ?? null };
}

/** Friends' answers on one shared look, as one verdict: more "love" than "no" is a like. */
export function friendsVerdict(opinions: { verdict: string }[]): boolean | null {
  const love = opinions.filter((o) => o.verdict === 'love').length;
  const no = opinions.filter((o) => o.verdict === 'no').length;
  return love > no ? true : no > love ? false : null;
}

/** Signed photo URLs for every item a response mentions. */
async function itemDetails(items: { id: string; imagePath: string | null }[], ids: string[]) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const wanted = [...new Set(ids)].map((id) => byId.get(id)).filter(Boolean) as typeof items;
  const urls = await signGarmentPhotos(wanted.map((i) => i.imagePath ?? '').filter(Boolean));
  return new Map(
    wanted.map((i) => [i.id, serializeItem(i as never, i.imagePath ? urls.get(i.imagePath) : undefined)]),
  );
}

// ── Feed: ranked looks + shopping for a day ─────────────────────────────────

const feedSchema = z.object({
  date: isoDay.optional(),
  occasion: z.string().max(40).optional(),
  formality: z.number().min(1).max(5).optional(),
  weather: weatherSchema,
  count: z.number().int().min(1).max(5).optional(),
});

/**
 * The recommender feed. Read-only: nothing is saved until the person picks a
 * look (POST /wear), so browsing occasions never overwrites today's outfit.
 */
recommendRouter.post(
  '/feed',
  asyncHandler(async (req, res) => {
    const parsed = feedSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'Invalid request', parsed.error.flatten());
    const body = parsed.data;

    const user = await getCurrentUser(req);
    const day = dayFrom(body.date);
    const { items, history, plan } = await loadSignals(user.id, day);

    const context = buildContext({
      date: day.toISOString().slice(0, 10),
      askedOccasion: body.occasion ?? null,
      askedFormality: body.formality ?? null,
      tempC: body.weather?.tempC ?? null,
      weatherSummary: body.weather?.summary ?? null,
      plan,
      profileOccasions: user.occasions,
      dressCode: user.dressCode,
    });

    const rec = await recommend({ user, items, history, context, count: body.count ?? 3, allowAi: await mayUse(req, 'ai') });
    const details = await itemDetails(items, [
      ...rec.looks.flatMap((l) => l.itemIds),
      ...rec.shopping.flatMap((s) => s.pairsWith),
    ]);

    res.json({
      ...rec,
      looks: rec.looks.map((l) => ({ ...l, items: l.itemIds.map((id) => details.get(id)).filter(Boolean) })),
      shopping: rec.shopping.map((s) => ({ ...s, pairsWithItems: s.pairsWith.map((id) => details.get(id)).filter(Boolean) })),
      wardrobeSize: items.length,
    });
  }),
);

// ── Ask: free-text questions to the stylist ─────────────────────────────────

const askSchema = z.object({
  message: z.string().trim().min(1).max(500),
  date: isoDay.optional(),
  weather: weatherSchema,
  count: z.number().int().min(1).max(5).optional(),
  /** The person's clock, so "what time is it" and "tonight" mean something. */
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  /** Earlier turns, oldest first, so "warmer" and "another one" follow on. */
  history: z
    .array(z.object({ role: z.enum(['user', 'zora']), text: z.string().max(600), itemIds: z.array(z.string().max(60)).max(30).optional() }))
    .max(10)
    .optional(),
});

/**
 * A message in, the stylist's own answer out: looks from their closet,
 * shopping ideas, or just a reply. See recommender/ask.ts. Read-only.
 */
recommendRouter.post(
  '/ask',
  asyncHandler(async (req, res) => {
    const parsed = askSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'Invalid request', parsed.error.flatten());
    const body = parsed.data;

    const user = await getCurrentUser(req);
    const day = dayFrom(body.date);
    const [{ items, history, plan }, upcoming, unavailable] = await Promise.all([
      loadSignals(user.id, day),
      prisma.plannedDay.findMany({
        where: { userId: user.id, date: { gte: day, lte: new Date(day.getTime() + 7 * DAY_MS) } },
        orderBy: { date: 'asc' },
        select: { date: true, label: true },
      }),
      prisma.wardrobeItem.count({ where: { userId: user.id, status: { not: 'available' } } }),
    ]);

    // "Warmer" alone says nothing about the occasion: the earlier asks do.
    const said = [body.message, ...(body.history ?? []).filter((t) => t.role === 'user').map((t) => t.text).reverse()];
    const occasion = said.map(occasionFromText).find((o) => o !== null) ?? null;
    const text = body.message.toLowerCase();
    const formality = /black tie|gala|very formal/.test(text) ? 5 : /smart|sharp|polished|formal/.test(text) ? 4 : /relaxed|comfy|comfortable|casual|chill/.test(text) ? 2 : null;
    const context = buildContext({
      date: day.toISOString().slice(0, 10),
      askedOccasion: occasion,
      askedFormality: formality,
      tempC: body.weather?.tempC ?? null,
      weatherSummary: body.weather?.summary ?? null,
      plan,
      profileOccasions: user.occasions,
      dressCode: user.dressCode,
    });
    // Without a reading, the season's typical figure must not pass as today's weather.
    const known = body.weather?.tempC != null;

    const rec = await askStylist({
      user,
      items,
      history,
      context: known ? context : { ...context, weatherSummary: 'no live reading, this is only typical for the season' },
      message: body.message,
      chat: body.history,
      time: body.time ?? null,
      upcoming: upcoming.map((p) => ({ date: p.date.toISOString().slice(0, 10), label: p.label })),
      unavailable,
      count: body.count ?? 3,
      allowAi: await mayUse(req, 'ai'),
    });
    const details = await itemDetails(items, [...rec.looks.flatMap((l) => l.itemIds), ...rec.shopping.flatMap((s) => s.pairsWith)]);

    res.json({
      ...rec,
      context,
      looks: rec.looks.map((l) => ({ ...l, items: l.itemIds.map((id) => details.get(id)).filter(Boolean) })),
      shopping: rec.shopping.map((s) => ({ ...s, pairsWithItems: s.pairsWith.map((id) => details.get(id)).filter(Boolean) })),
      wardrobeSize: items.length,
    });
  }),
);

// ── Wear: save a chosen look as the day's outfit ────────────────────────────

const wearSchema = z.object({
  date: isoDay.optional(),
  itemIds: z.array(z.string()).min(1).max(8),
  headline: z.string().min(1).max(120),
  subhead: z.string().max(200).optional(),
  occasion: z.string().max(40).optional(),
  reasons: z.array(z.string().max(300)).max(6).optional(),
});

async function saveDayOutfit(args: {
  userId: string;
  forDate: Date;
  itemIds: string[];
  headline: string;
  subhead?: string | null;
  occasion?: string | null;
  reasoning: string[];
  /** Set when the person picked this look themselves ("Wear this"): it counts as a like. */
  chosen?: boolean;
}) {
  // One outfit per user per day (@@unique([userId, forDate])): choosing again replaces it.
  return prisma.$transaction(async (tx) => {
    const old = await tx.outfit.findFirst({
      where: { userId: args.userId, forDate: args.forDate },
      select: { liked: true, outfitItems: { select: { itemId: true } } },
    });
    const oldIds = old?.outfitItems.map((oi) => oi.itemId) ?? [];
    const same = oldIds.length === args.itemIds.length && oldIds.every((id) => args.itemIds.includes(id));
    if (old && !same) {
      // A verdict given on the old look must outlive its row. A suggestion the
      // person replaced with their own pick, never rated, counts as a pass.
      const liked = old.liked ?? (args.chosen ? false : null);
      if (liked !== null) {
        await tx.lookReaction.create({ data: { userId: args.userId, itemIds: oldIds, liked, source: 'replaced' } });
      }
    }
    await tx.outfit.deleteMany({ where: { userId: args.userId, forDate: args.forDate } });
    return tx.outfit.create({
      data: {
        userId: args.userId,
        ...(args.chosen ? { liked: true, feedbackAt: new Date() } : {}),
        headline: args.headline,
        subhead: args.subhead ?? null,
        occasion: args.occasion ?? null,
        reasoning: args.reasoning,
        forDate: args.forDate,
        outfitItems: { create: args.itemIds.map((itemId, position) => ({ itemId, position })) },
      },
      include: { outfitItems: { include: { item: true } } },
    });
  });
}

async function respondWithOutfit(res: import('express').Response, outfit: Awaited<ReturnType<typeof saveDayOutfit>>, extra: object) {
  const photoUrls = await signGarmentPhotos(outfit.outfitItems.map((oi) => oi.item.imagePath ?? '').filter(Boolean));
  res.status(201).json({
    ...serializeOutfit(outfit),
    itemDetails: outfit.outfitItems
      .sort((a, b) => a.position - b.position)
      .map((oi) => serializeItem(oi.item, oi.item.imagePath ? photoUrls.get(oi.item.imagePath) : undefined)),
    ...extra,
  });
}

recommendRouter.post(
  '/wear',
  asyncHandler(async (req, res) => {
    const parsed = wearSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'Invalid request', parsed.error.flatten());
    const user = await getCurrentUser(req);

    // Only the caller's own clothes can go into their outfit.
    const owned = await prisma.wardrobeItem.findMany({
      where: { userId: user.id, id: { in: parsed.data.itemIds } },
      select: { id: true },
    });
    const ownedIds = new Set(owned.map((o) => o.id));
    const itemIds = parsed.data.itemIds.filter((id) => ownedIds.has(id));
    if (!itemIds.length) throw new HttpError(400, 'None of those pieces are in your wardrobe.');

    const outfit = await saveDayOutfit({
      userId: user.id,
      forDate: dayFrom(parsed.data.date),
      itemIds,
      headline: parsed.data.headline,
      subhead: parsed.data.subhead,
      occasion: parsed.data.occasion,
      reasoning: parsed.data.reasons ?? [],
      chosen: true,
    });
    // Picked for today (the app's date, within a day of the server's): the
    // pieces are being worn, which drives rotation. Once a day per piece.
    const forDate = dayFrom(parsed.data.date);
    if (Math.abs(forDate.getTime() - todayUTC().getTime()) <= DAY_MS) {
      await prisma.wardrobeItem.updateMany({
        where: { userId: user.id, id: { in: itemIds }, OR: [{ lastWorn: null }, { lastWorn: { lt: new Date(Date.now() - 12 * 3_600_000) } }] },
        data: { timesWorn: { increment: 1 }, lastWorn: new Date(), dustOff: false },
      });
    }
    await respondWithOutfit(res, outfit, {});
  }),
);

// ── The "what should I wear" questionnaire ──────────────────────────────────

const answersSchema = z.object({
  occasion: z.string().optional(),
  formality: z.string().optional(),
  mood: z.array(z.string()).optional(),
  colorTheme: z.string().optional(),
  repeatPolicy: z.string().optional(),
  notes: z.string().max(500).optional(),
  weather: weatherSchema,
  /** The app's local date (YYYY-MM-DD) the look is for; defaults to today in UTC. */
  date: isoDay.optional(),
});

/**
 * Answers in, one outfit out — now driven by the same recommender as the
 * feed, with the answers as extra context. The top look is saved as the
 * day's outfit (the row the Today screen and the mirror read).
 */
recommendRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const parsed = answersSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'Invalid answers', parsed.error.flatten());
    const a = parsed.data;

    const user = await getCurrentUser(req);
    const day = dayFrom(a.date);
    const { items, history, plan } = await loadSignals(user.id, day);
    if (!items.length) {
      throw new HttpError(409, 'Nothing is available to wear. Add some clothes, or mark your laundry as done.');
    }

    const context = buildContext({
      date: day.toISOString().slice(0, 10),
      askedOccasion: a.occasion ?? null,
      askedFormality: a.formality ? Number(a.formality) : null,
      tempC: a.weather?.tempC ?? null,
      weatherSummary: a.weather?.summary ?? null,
      plan,
      profileOccasions: user.occasions,
      dressCode: user.dressCode,
    });
    const prefs: Prefs = { mood: a.mood, colorTheme: a.colorTheme, repeatPolicy: a.repeatPolicy, notes: a.notes };

    const rec = await recommend({ user, items, history, context, prefs, count: 3, allowAi: await mayUse(req, 'ai') });
    const top = rec.looks[0];
    if (!top) throw new HttpError(422, 'Could not assemble an outfit from your wardrobe.');

    const outfit = await saveDayOutfit({
      userId: user.id,
      forDate: day,
      itemIds: top.itemIds,
      headline: top.headline,
      subhead: top.subhead,
      occasion: a.occasion ?? context.occasion,
      reasoning: [...top.reasons, top.stylingNote].filter(Boolean),
    });

    const details = await itemDetails(items, rec.looks.slice(1).flatMap((l) => l.itemIds));
    await respondWithOutfit(res, outfit, {
      stylingNote: top.stylingNote,
      aiGenerated: rec.aiGenerated,
      match: top.match,
      context: rec.context,
      shopping: rec.shopping,
      alternatives: rec.looks.slice(1).map((l) => ({ ...l, items: l.itemIds.map((id) => details.get(id)).filter(Boolean) })),
    });
  }),
);

const reactSchema = z.object({
  itemIds: z.array(z.string()).min(1).max(8),
  liked: z.boolean(),
  source: z.enum(['feed', 'ask', 'tryon']),
});

/**
 * A like or pass on pieces that are not the day's outfit: "Not for me" on a
 * suggestion, or keeping / dropping a look after trying it on.
 */
recommendRouter.post(
  '/react',
  asyncHandler(async (req, res) => {
    const parsed = reactSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'Invalid request', parsed.error.flatten());
    const user = await getCurrentUser(req);
    const owned = await prisma.wardrobeItem.findMany({
      where: { userId: user.id, id: { in: parsed.data.itemIds } },
      select: { id: true },
    });
    if (!owned.length) throw new HttpError(400, 'None of those pieces are in your wardrobe.');
    const reaction = await prisma.lookReaction.create({
      data: { userId: user.id, itemIds: owned.map((o) => o.id), liked: parsed.data.liked, source: parsed.data.source },
      select: { id: true, liked: true },
    });
    res.status(201).json(reaction);
  }),
);

const feedbackSchema = z.object({ liked: z.boolean() });

/**
 * Records a yes/no on a suggestion. The recommender's taste model reads these
 * back: a "no" stops those pieces being offered together and cools their
 * colours; a "yes" pulls the next looks towards them.
 */
recommendRouter.post(
  '/:id/feedback',
  asyncHandler(async (req, res) => {
    const parsed = feedbackSchema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, 'Invalid body', parsed.error.flatten());

    const user = await getCurrentUser(req);
    const existing = await prisma.outfit.findFirst({
      where: { id: req.params.id, userId: user.id },
      select: { id: true },
    });
    if (!existing) throw notFound('Outfit');

    const outfit = await prisma.outfit.update({
      where: { id: existing.id },
      data: { liked: parsed.data.liked, feedbackAt: new Date() },
      select: { id: true, liked: true },
    });
    res.json(outfit);
  }),
);
