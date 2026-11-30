import { Router } from 'express';
import { z } from 'zod';
import { createDecartClient } from '@decartai/sdk';

import { asyncHandler, HttpError } from '../lib/http.js';
import { isSecretStable } from '../mirror/identity.js';
import { isScreenOnline, mirrorStats, MIRROR_WS_PATH } from '../mirror/hub.js';

/**
 * REST half of the mirror: config for the screen page, and short-lived Decart
 * client tokens. The permanent DECART_API_KEY never leaves this server.
 */
export const mirrorRouter = Router();

const decartApiKey = process.env.DECART_API_KEY;
export const decartModel = process.env.DECART_MODEL ?? 'lucy-vton-latest';
export const isDecartConfigured = Boolean(decartApiKey);

const decart = decartApiKey ? createDecartClient({ apiKey: decartApiKey }) : null;

mirrorRouter.get('/config', (_req, res) => {
  res.json({
    decartEnabled: isDecartConfigured,
    model: decartModel,
    wsPath: MIRROR_WS_PATH,
    stablePairing: isSecretStable,
  });
});

mirrorRouter.get('/status', (_req, res) => {
  res.json({ ...mirrorStats(), decartEnabled: isDecartConfigured });
});

const tokenSchema = z.object({ screenKey: z.string().min(32).max(128) });

/**
 * Mints a Decart client token for a screen.
 *
 * Only a screen that is connected to the relay right now gets one: the caller
 * must prove it holds that screen's secret key. Without this check anyone could
 * hit the endpoint and spend the account's realtime minutes.
 */
mirrorRouter.post(
  '/decart-token',
  asyncHandler(async (req, res) => {
    if (!decart) {
      throw new HttpError(503, 'Try-on is not configured: set DECART_API_KEY on the server.');
    }
    const parsed = tokenSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'screenKey is required');
    if (!isScreenOnline(parsed.data.screenKey)) {
      throw new HttpError(403, 'Only a connected mirror screen can start a try-on session.');
    }

    try {
      const token = await decart.tokens.create({
        expiresIn: 120,
        allowedModels: [decartModel],
      });
      res.json(token);
    } catch (err) {
      console.error('[mirror] Decart token mint failed:', err);
      throw new HttpError(502, 'Could not get a session token from Decart.');
    }
  }),
);
