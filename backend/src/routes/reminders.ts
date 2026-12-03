import { Router } from 'express';
import { z } from 'zod';

import { getCurrentUser } from '../lib/currentUser.js';
import { asyncHandler, HttpError, notFound } from '../lib/http.js';
import { charge } from '../lib/limits.js';
import { prisma } from '../lib/prisma.js';
import { deliver, isPushEndpoint, localNow, pushKeys } from '../lib/reminders.js';

/**
 *   GET    /key    the public key a browser subscribes with
 *   POST   /find   this device's reminder, if any
 *   PUT    /       turn it on or change the time
 *   DELETE /       turn it off
 *   POST   /test   send today's look now
 */
export const remindersRouter = Router();

remindersRouter.get(
  '/key',
  asyncHandler(async (_req, res) => {
    res.json({ publicKey: (await pushKeys()).publicKey });
  }),
);

const endpoint = z.string().max(1000).refine(isPushEndpoint, 'Unknown push service');
const setSchema = z.object({
  subscription: z.object({ endpoint, keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }) }),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  timezone: z.string().max(60).refine((t) => localNow(t, new Date()) !== null, 'Unknown time zone'),
});
const byEndpoint = z.object({ endpoint });

remindersRouter.post(
  '/find',
  asyncHandler(async (req, res) => {
    const parsed = byEndpoint.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'Send { endpoint }.');
    const user = await getCurrentUser(req);
    const r = await prisma.reminder.findFirst({ where: { endpoint: parsed.data.endpoint, userId: user.id } });
    res.json({ time: r?.time ?? null });
  }),
);

remindersRouter.put(
  '/',
  asyncHandler(async (req, res) => {
    const parsed = setSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, "This browser's notification details aren't usable.", parsed.error.flatten());
    const user = await getCurrentUser(req);
    const { subscription, time, timezone } = parsed.data;
    if ((await prisma.reminder.count({ where: { userId: user.id } })) >= 6) {
      const mine = await prisma.reminder.findFirst({ where: { userId: user.id, endpoint: subscription.endpoint } });
      if (!mine) throw new HttpError(400, 'Reminders are on for too many devices already.');
    }
    const data = { userId: user.id, p256dh: subscription.keys.p256dh, auth: subscription.keys.auth, time, timezone };
    // The device belongs to whoever is using it now.
    await prisma.reminder.upsert({ where: { endpoint: subscription.endpoint }, create: { endpoint: subscription.endpoint, ...data }, update: { ...data, lastSent: null } });
    res.json({ time });
  }),
);

remindersRouter.delete(
  '/',
  asyncHandler(async (req, res) => {
    const parsed = byEndpoint.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'Send { endpoint }.');
    const user = await getCurrentUser(req);
    await prisma.reminder.deleteMany({ where: { endpoint: parsed.data.endpoint, userId: user.id } });
    res.json({ time: null });
  }),
);

remindersRouter.post(
  '/test',
  asyncHandler(async (req, res) => {
    const parsed = byEndpoint.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'Send { endpoint }.');
    const user = await getCurrentUser(req);
    const r = await prisma.reminder.findFirst({ where: { endpoint: parsed.data.endpoint, userId: user.id }, include: { user: true } });
    if (!r) throw notFound('Reminder');
    await charge(req, 'fetch');
    const date = localNow(r.timezone, new Date())!.date;
    if (!(await deliver(r, date))) throw new HttpError(502, "The notification couldn't be delivered. Turn the reminder off and on again.");
    res.json({ sent: true });
  }),
);
