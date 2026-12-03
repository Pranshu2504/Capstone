import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';

import { isStylistConfigured } from '../lib/claude.js';
import { getCurrentUser } from '../lib/currentUser.js';
import { charge, mayUse } from '../lib/limits.js';
import { asyncHandler, HttpError } from '../lib/http.js';
import { prisma } from '../lib/prisma.js';
import { isSpeechConfigured, REPLY_LANGUAGES, speak, transcribe, translate } from '../lib/sarvam.js';
import { understand } from '../voice/intent.js';

/**
 * The voice agent:
 *   GET  /status   what's set up
 *   POST /listen   a short WAV clip → English text (Sarvam)
 *   POST /command  text → reply + actions for the app to carry out
 *   POST /speak    reply text → audio (Sarvam)
 */
export const voiceRouter = Router();

/** Speech costs money per call: a simple per-address ceiling. */
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 90;
const calls = new Map<string, number[]>();

voiceRouter.use((req, _res, next) => {
  if (req.method === 'GET') return next();
  const key = req.get('x-forwarded-for')?.split(',')[0]?.trim() || req.ip || 'unknown';
  const now = Date.now();
  const recent = (calls.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) return next(new HttpError(429, 'Too many voice requests. Wait a minute.'));
  recent.push(now);
  if (calls.size > 5000) calls.clear();
  calls.set(key, recent);
  next();
});

voiceRouter.get('/status', (_req, res) => {
  res.json({ speech: isSpeechConfigured, brain: isStylistConfigured ? 'claude' : 'rules' });
});

/** ~12 s of 16 kHz mono is under 400 KB. */
const clip = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1.5 * 1024 * 1024, files: 1 } });

voiceRouter.post(
  '/listen',
  clip.single('audio'),
  asyncHandler(async (req, res) => {
    const audio = req.file?.buffer;
    if (!audio || audio.length < 1000 || audio.subarray(0, 4).toString() !== 'RIFF') throw new HttpError(400, 'Send a WAV recording as "audio".');
    await charge(req, 'speech');
    res.json({ transcript: await transcribe(audio) });
  }),
);

const commandSchema = z.object({
  text: z.string().trim().min(1).max(500),
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  history: z.array(z.object({ role: z.enum(['user', 'zora']), text: z.string().max(600) })).max(10).optional(),
  lastItemIds: z.array(z.string().max(100)).max(8).optional(),
});

voiceRouter.post(
  '/command',
  asyncHandler(async (req, res) => {
    const parsed = commandSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'Send { text, today }.', parsed.error.flatten());
    const user = await getCurrentUser(req);
    const pieces = await prisma.wardrobeItem.findMany({
      where: { userId: user.id },
      select: { id: true, name: true, category: true, colorName: true, fabric: true, status: true },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
    // The AI allowance is only spent if the free rules can't handle it.
    const { text, today, history, lastItemIds } = parsed.data;
    res.json(await understand(text, pieces, today, history, () => mayUse(req, 'ai'), { lastItemIds }));
  }),
);

voiceRouter.post(
  '/speak',
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({ text: z.string().trim().min(1).max(600), language: z.enum(REPLY_LANGUAGES).default('en-IN') })
      .safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'Send { text }.');
    await charge(req, 'speech');
    const { language } = parsed.data;
    const text = await translate(parsed.data.text, language);
    // The words come back too, so the screen shows what is being said.
    res.json({ text, audio: await speak(text.slice(0, 1500), language), mimeType: 'audio/wav' });
  }),
);
