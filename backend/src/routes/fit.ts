import { Router } from 'express';
import { z } from 'zod';

import { assessFit, brandKey, learnedSize, sizingFor } from '../fit/fit.js';
import { parseSize } from '../fit/size.js';
import { getCurrentUser } from '../lib/currentUser.js';
import { asyncHandler, HttpError, notFound } from '../lib/http.js';
import { prisma } from '../lib/prisma.js';

/**
 *   POST /check  will these fit? Saved pieces by id, or one described garment.
 *   POST /brand  remember (or forget) the size they wear in a brand.
 * Advice only; nothing here ever blocks a try-on.
 */
export const fitRouter = Router();

const checkSchema = z.union([
  z.object({ itemIds: z.array(z.string().max(100)).min(1).max(8) }),
  z.object({
    name: z.string().trim().min(1).max(200),
    category: z.string().trim().min(1).max(60),
    sizeLabel: z.string().trim().max(24).nullish(),
    brand: z.string().trim().max(40).nullish(),
  }),
]);

fitRouter.post(
  '/check',
  asyncHandler(async (req, res) => {
    const parsed = checkSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'Send { itemIds } or a garment { name, category, sizeLabel }.');
    const user = await getCurrentUser(req);
    if ('itemIds' in parsed.data) {
      const items = await prisma.wardrobeItem.findMany({ where: { id: { in: parsed.data.itemIds }, userId: user.id } });
      if (!items.length) throw notFound('Wardrobe item');
      res.json({ results: items.map((i) => ({ itemId: i.id, name: i.name, ...assessFit(user, i) })) });
      return;
    }
    res.json({ results: [{ name: parsed.data.name, ...assessFit(user, parsed.data) }] });
  }),
);

const brandSchema = z.object({
  brand: z.string().trim().min(1).max(40),
  area: z.enum(['top', 'bottom', 'shoes']),
  size: z.string().trim().max(24).nullable(),
});

fitRouter.post(
  '/brand',
  asyncHandler(async (req, res) => {
    const parsed = brandSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'Send { brand, area, size }.');
    const { brand, area, size } = parsed.data;
    if (size && !parseSize(size, area)) throw new HttpError(400, `"${size}" isn't a size I can read.`);
    const key = brandKey(brand);
    if (!key) throw new HttpError(400, 'Enter a brand name.');
    const user = await getCurrentUser(req);
    const all = { ...((user.brandSizes ?? {}) as Record<string, Record<string, string>>) };
    const entry = { ...all[key] };
    if (size) entry[area] = size;
    else delete entry[area];
    if (Object.keys(entry).length) all[key] = entry;
    else delete all[key];
    if (Object.keys(all).length > 60) throw new HttpError(400, 'That is a lot of brands. Remove one first.');
    await prisma.user.update({ where: { id: user.id }, data: { brandSizes: all } });
    res.json({ brandSizes: all });
  }),
);

const feedbackSchema = z.object({ itemId: z.string().max(100), feel: z.enum(['good', 'tight', 'loose']).nullable() });

/** "It fit" / "too tight": remembered for the piece, and teaches their size in its brand. */
fitRouter.post(
  '/feedback',
  asyncHandler(async (req, res) => {
    const parsed = feedbackSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'Send { itemId, feel }.');
    const { itemId, feel } = parsed.data;
    const user = await getCurrentUser(req);
    const item = await prisma.wardrobeItem.findFirst({ where: { id: itemId, userId: user.id } });
    if (!item) throw notFound('Wardrobe item');
    const saved = await prisma.wardrobeItem.update({ where: { id: item.id }, data: { fitFeedback: feel } });

    let learned: string | null = null;
    const sizing = sizingFor(item);
    const key = item.brand ? brandKey(item.brand) : '';
    if (feel && key && item.sizeLabel && 'area' in sizing) {
      const size = learnedSize(item.sizeLabel, sizing.area, feel);
      const all = { ...((user.brandSizes ?? {}) as Record<string, Record<string, string>>) };
      // A size that fit is proof; a guess from "tight" or "loose" never overwrites one already there.
      if (size && (feel === 'good' || !all[key]?.[sizing.area]) && (all[key] || Object.keys(all).length < 60)) {
        all[key] = { ...all[key], [sizing.area]: size };
        await prisma.user.update({ where: { id: user.id }, data: { brandSizes: all } });
        learned = `In ${item.brand}, we'll take your size as ${size}.`;
      }
    }
    const fresh = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    res.json({ fit: { itemId, name: saved.name, ...assessFit(fresh, saved) }, learned });
  }),
);
