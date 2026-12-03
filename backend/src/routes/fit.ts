import { Prisma } from '@prisma/client';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';

import { assessFit, brandKey, learnedSize, sizingFor } from '../fit/fit.js';
import { parseSize } from '../fit/size.js';
import { parseChart } from '../fit/chart.js';
import { isStylistConfigured } from '../lib/claude.js';
import { charge } from '../lib/limits.js';
import { readChartPhoto } from '../services/chartVision.js';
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

const chartPhoto = multer({ storage: multer.memoryStorage(), limits: { fileSize: 6 * 1024 * 1024, files: 1 } });
const chartSchema = z.object({ itemId: z.string().max(100), text: z.string().trim().max(4000).optional(), remove: z.union([z.boolean(), z.literal('true')]).optional() });

/** Adds (or removes) the brand's size chart for a piece: pasted text, or a screenshot. */
fitRouter.post(
  '/chart',
  chartPhoto.single('photos'),
  asyncHandler(async (req, res) => {
    const parsed = chartSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'Send { itemId } with the chart as text or a photo.');
    const user = await getCurrentUser(req);
    const item = await prisma.wardrobeItem.findFirst({ where: { id: parsed.data.itemId, userId: user.id } });
    if (!item) throw notFound('Wardrobe item');

    let chart = null;
    if (!parsed.data.remove) {
      if (req.file) {
        if (!/^image\/(jpeg|png|webp)$/.test(req.file.mimetype)) throw new HttpError(400, 'Use a JPEG, PNG or WebP screenshot.');
        if (!isStylistConfigured) throw new HttpError(503, 'Reading screenshots needs the AI key on the server. Paste the chart as text instead.');
        await charge(req, 'vision');
        chart = await readChartPhoto(req.file.buffer.toString('base64'), req.file.mimetype);
      } else if (parsed.data.text) chart = parseChart(parsed.data.text);
      else throw new HttpError(400, 'Paste the chart or choose a screenshot.');
      if (!chart) throw new HttpError(422, "I couldn't find sizes with chest or waist numbers in that. Include the header row, like: Size, Chest, Waist.");
    }
    const saved = await prisma.wardrobeItem.update({ where: { id: item.id }, data: { sizeChart: chart ? (chart as object) : Prisma.DbNull } });
    res.json({ chart, fit: { itemId: item.id, name: saved.name, ...assessFit(user, saved) } });
  }),
);
