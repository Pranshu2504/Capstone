import { Router, type Request } from 'express';
import { z } from 'zod';
import { createDecartClient } from '@decartai/sdk';

import { asyncHandler, HttpError } from '../lib/http.js';
import { take } from '../lib/limits.js';
import { prisma } from '../lib/prisma.js';
import { isSecretStable, screenIdFromKey } from '../mirror/identity.js';
import { isScreenOnline, mirrorStats, MIRROR_WS_PATH } from '../mirror/hub.js';

/**
 * REST half of the mirror: config for the screen page, and the credentials
 * the screen needs to open a live try-on session. Provider API keys never
 * leave this server.
 *
 * Two live try-on providers, same shape (server mints a session, the browser
 * streams the camera through the provider's SDK):
 *   - iKawn Mirror  (IKAWN_API_KEY)  https://platform.ikawn.com/documentation
 *   - Decart Lucy   (DECART_API_KEY) https://docs.platform.decart.ai
 * TRYON_PROVIDER picks the primary; the other, if configured, is the fallback
 * the screen switches to when the primary cannot start a session.
 */
export const mirrorRouter = Router();

type Provider = 'ikawn' | 'decart';

const ikawnApiKey = process.env.IKAWN_API_KEY;
const ikawnBase = (process.env.IKAWN_API_BASE ?? 'https://api.ikawn.com/v1').replace(/\/+$/, '');
const decartApiKey = process.env.DECART_API_KEY;
export const decartModel = process.env.DECART_MODEL ?? 'lucy-vton-latest';

export const isIkawnConfigured = Boolean(ikawnApiKey);
export const isDecartConfigured = Boolean(decartApiKey);

const enabled: Record<Provider, boolean> = { ikawn: isIkawnConfigured, decart: isDecartConfigured };

function resolvePrimary(): Provider | null {
  const wanted = process.env.TRYON_PROVIDER?.toLowerCase();
  if ((wanted === 'ikawn' || wanted === 'decart') && enabled[wanted]) return wanted;
  if (isIkawnConfigured) return 'ikawn';
  if (isDecartConfigured) return 'decart';
  return null;
}
export const primaryProvider = resolvePrimary();
export const fallbackProvider: Provider | null =
  primaryProvider && enabled[primaryProvider === 'ikawn' ? 'decart' : 'ikawn']
    ? primaryProvider === 'ikawn'
      ? 'decart'
      : 'ikawn'
    : null;

const decart = decartApiKey ? createDecartClient({ apiKey: decartApiKey }) : null;

mirrorRouter.get('/config', (_req, res) => {
  res.json({
    tryonEnabled: primaryProvider !== null,
    providers: { ikawn: isIkawnConfigured, decart: isDecartConfigured },
    primary: primaryProvider,
    fallback: fallbackProvider,
    model: decartModel,
    wsPath: MIRROR_WS_PATH,
    stablePairing: isSecretStable,
  });
});

mirrorRouter.get(
  '/status',
  asyncHandler(async (_req, res) => {
    // What the server's own iKawn key has left: the first thing to check when try-on won't start.
    const liveSecondsLeft = ikawnApiKey ? await ikawnSecondsLeft() : null;
    res.json({ ...mirrorStats(), primary: primaryProvider, fallback: fallbackProvider, liveSecondsLeft });
  }),
);

const screenKey = z.string().min(32).max(128);

/** Only a screen connected to the relay right now may spend provider credit. */
function requireOnlineScreen(key: string): void {
  if (!isScreenOnline(key)) {
    throw new HttpError(403, 'Only a connected mirror screen can start a try-on session.');
  }
}

export const SIGN_IN_FOR_LIVE = 'Sign in to ZORA on your phone and pair this mirror to use live try-on.';

/**
 * Paid sessions are for signed-in people only. Anyone can open the public
 * /screen page, so being a connected screen proves nothing: the screen counts
 * as the account it is paired with, and that account must be signed in (not
 * a guest). A pairing reset (new epoch) ends it.
 */
export async function signedInOwner(key: string, epoch: number): Promise<{ id: string }> {
  const link = await prisma.mirrorScreen.findUnique({
    where: { screenId: screenIdFromKey(key) },
    select: { epoch: true, user: { select: { id: true, supabaseId: true } } },
  });
  if (!link || link.epoch !== epoch || !link.user.supabaseId) throw new HttpError(403, SIGN_IN_FOR_LIVE);
  return link.user;
}

/** Counted against the signed-in owner, their network and the whole server. */
function spendLive(req: Request, owner: { id: string }): void {
  const refused = take('live', { id: owner.id, guest: false, ip: req.ip ?? 'unknown' });
  if (refused) throw new HttpError(429, refused);
}

// ── Try-on log ──────────────────────────────────────────────────────────────

/** The last things connected screens said about their try-ons. In memory only. */
const tryonLog: string[] = [];
const LOG_KEPT = 150;

/** Long unbroken strings are tokens or ids: none of them belong in a readable log. */
export const redact = (line: string) => line.replace(/[A-Za-z0-9_=-]{24,}(\.[A-Za-z0-9_=-]+)*/g, '[…]');

function record(line: string): void {
  tryonLog.push(`${new Date().toISOString().slice(11, 23)} ${redact(line)}`);
  if (tryonLog.length > LOG_KEPT) tryonLog.shift();
}

mirrorRouter.post('/log', (req, res) => {
  const parsed = z.object({ screenKey, line: z.string().min(1).max(300) }).safeParse(req.body ?? {});
  if (!parsed.success) throw new HttpError(400, 'Send { screenKey, line }.');
  requireOnlineScreen(parsed.data.screenKey);
  record(`screen: ${parsed.data.line.replace(/\s+/g, ' ')}`);
  res.status(204).end();
});

mirrorRouter.get('/log', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ lines: tryonLog });
});

// ── iKawn ───────────────────────────────────────────────────────────────────

/**
 * A balance comfortably above zero, checked in the last minute, is trusted
 * without asking again: the usage call otherwise sits in front of every
 * session start. Low balances are always rechecked.
 */
let lastBalance: { at: number; seconds: number } | null = null;
const BALANCE_TTL = 60_000;
const BALANCE_COMFORT = 120;

/** Seconds left on the iKawn account, or null when the usage endpoint can't say. */
async function ikawnSecondsLeft(): Promise<number | null> {
  if (lastBalance && Date.now() - lastBalance.at < BALANCE_TTL && lastBalance.seconds > BALANCE_COMFORT) {
    return lastBalance.seconds;
  }
  const seconds = await fetchIkawnSecondsLeft();
  lastBalance = seconds === null ? null : { at: Date.now(), seconds };
  return seconds;
}

async function fetchIkawnSecondsLeft(): Promise<number | null> {
  try {
    const r = await fetch(`${ikawnBase}/usage`, {
      headers: { Authorization: `Bearer ${ikawnApiKey}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { available_seconds?: string | number };
    const n = Number(j.available_seconds);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

let balance: { left: number; at: number } | null = null;
const BALANCE_FRESH_MS = 5 * 60_000;
const BALANCE_COMFORTABLE = 60;

async function readBalance(): Promise<number | null> {
  const left = await ikawnSecondsLeft();
  balance = left === null ? null : { left, at: Date.now() };
  return left;
}

/**
 * The balance without making a try-on wait for it: a recent, comfortable figure
 * is used at once and refreshed behind. A low or old one is read again first.
 */
function secondsLeft(): Promise<number | null> {
  if (balance && balance.left >= BALANCE_COMFORTABLE && Date.now() - balance.at < BALANCE_FRESH_MS) {
    const { left } = balance;
    void readBalance();
    return Promise.resolve(left);
  }
  return readBalance();
}

const ikawnSessionSchema = z.object({
  screenKey,
  epoch: z.coerce.number().int().min(0).default(0),
  capability: z.enum(['tryon', 'video_edit']),
  queue: z.boolean().optional(),
  /** One per deliberate connection; reused by the SDK when it retries. */
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{8,128}$/),
});

/**
 * Creates an iKawn live session and returns iKawn's response unchanged (201
 * admitted, 202 queued, 200 replay). The hosted SDK needs the whole body,
 * including the scoped session token it uses for heartbeats and queue polls.
 */
mirrorRouter.post(
  '/ikawn-session',
  asyncHandler(async (req, res) => {
    if (!ikawnApiKey) throw new HttpError(503, 'iKawn is not configured: set IKAWN_API_KEY on the server.');
    const parsed = ikawnSessionSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'Invalid session request', parsed.error.flatten());
    requireOnlineScreen(parsed.data.screenKey);
    try {
      spendLive(req, await signedInOwner(parsed.data.screenKey, parsed.data.epoch));
    } catch (err) {
      record(`server: session refused: ${err instanceof Error ? err.message : 'not allowed'}`);
      throw err;
    }

    // An empty balance otherwise surfaces in the browser as an opaque stream error.
    const left = await secondsLeft();
    record(`server: session asked (${parsed.data.capability}), ${left ?? 'unknown'} s left`);
    if (left !== null && left < 3) {
      throw new HttpError(
        402,
        `iKawn is out of try-on seconds (${left} left). Top up the iKawn account, then try again.`,
      );
    }

    let upstream: Response;
    try {
      upstream = await fetch(`${ikawnBase}/sessions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ikawnApiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': parsed.data.idempotencyKey,
        },
        body: JSON.stringify({
          capability: parsed.data.capability,
          ...(parsed.data.queue === undefined ? {} : { queue: parsed.data.queue }),
        }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      console.error('[mirror] iKawn unreachable:', err instanceof Error ? err.message : err);
      record('server: could not reach iKawn');
      throw new HttpError(502, 'Could not reach iKawn.');
    }

    const body = await upstream.json().catch(() => ({}));
    const connection = (body as { connection?: { transport?: string } }).connection;
    record(`server: iKawn answered ${upstream.status}${connection?.transport ? `, ${connection.transport}` : ''}`);
    if (!upstream.ok) {
      const e = (body as { error?: { code?: string; message?: string; request_id?: string } }).error;
      console.warn(`[mirror] iKawn session refused: ${upstream.status} ${e?.code ?? ''} ${e?.request_id ?? ''}`);
      record(`server: refused ${e?.code ?? ''} ${e?.message ?? ''}`);
      const retryAfter = upstream.headers.get('retry-after');
      if (retryAfter) res.set('Retry-After', retryAfter);
      res
        .status(upstream.status)
        .set('Cache-Control', 'no-store')
        .json({ error: e?.message ?? `iKawn refused the session (${upstream.status})`, code: e?.code, requestId: e?.request_id });
      return;
    }

    // Scoped to this one session; never cache it.
    res.status(upstream.status).set('Cache-Control', 'no-store').json(body);
  }),
);

// ── Decart ──────────────────────────────────────────────────────────────────

/** Mints a short-lived Decart client token for a connected screen. */
mirrorRouter.post(
  '/decart-token',
  asyncHandler(async (req, res) => {
    if (!decart) throw new HttpError(503, 'Decart is not configured: set DECART_API_KEY on the server.');
    const parsed = z.object({ screenKey, epoch: z.coerce.number().int().min(0).default(0) }).safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, 'screenKey is required');
    requireOnlineScreen(parsed.data.screenKey);
    spendLive(req, await signedInOwner(parsed.data.screenKey, parsed.data.epoch));

    try {
      const token = await decart.tokens.create({ expiresIn: 120, allowedModels: [decartModel] });
      res.set('Cache-Control', 'no-store').json(token);
    } catch (err) {
      console.error('[mirror] Decart token mint failed:', err);
      throw new HttpError(502, 'Could not get a session token from Decart.');
    }
  }),
);
