/**
 * Daily ceilings on everything that spends money (AI, speech, try-on) so one
 * visitor, or a script, can't drain the credits. Counted per person, per
 * network address and for the whole server. Held in memory: they reset when
 * the server restarts.
 */
import type { NextFunction, Request, Response } from 'express';

import { getCurrentUser, isGuest } from './currentUser.js';
import { HttpError } from './http.js';

export type Spend = 'ai' | 'vision' | 'speech' | 'tryon' | 'live' | 'fetch' | 'extract';

const PER_DAY: Record<Spend, { guest: number; account: number; server: number }> = {
  ai: { guest: 60, account: 300, server: 3000 },
  vision: { guest: 20, account: 120, server: 800 },
  speech: { guest: 150, account: 600, server: 5000 },
  tryon: { guest: 5, account: 30, server: 150 },
  live: { guest: 20, account: 20, server: 150 },
  fetch: { guest: 80, account: 400, server: 5000 },
  // Cutting a worn garment out of a photo spends FASHN credit, as try-on does.
  extract: { guest: 3, account: 20, server: 40 },
};
/** Several people can share an address (a home, a college network). */
const ADDRESS_FACTOR = 4;

const LABEL: Record<Spend, string> = {
  ai: 'AI requests', vision: 'photo readings', speech: 'voice requests', tryon: 'try-ons', live: 'live try-on sessions', fetch: 'link lookups', extract: 'worn-photo cut-outs',
};

let day = '';
const used = new Map<string, number>();

/** ZORA_LIMIT_TRYON=500 etc. raises or lowers the whole-server ceiling. */
const serverCap = (kind: Spend) => Number(process.env[`ZORA_LIMIT_${kind.toUpperCase()}`] ?? PER_DAY[kind].server);

/** Takes `units` from today's allowance, or returns why not. Nothing is taken on refusal. */
export function take(kind: Spend, who: { id?: string; guest: boolean; ip: string }, units = 1, now = new Date()): string | null {
  const today = now.toISOString().slice(0, 10);
  if (today !== day) {
    day = today;
    used.clear();
  }
  const mine = who.guest ? PER_DAY[kind].guest : PER_DAY[kind].account;
  const buckets: [string, number, string][] = [
    [`${kind}:server`, serverCap(kind), `ZORA has reached today's limit for ${LABEL[kind]}. Try again tomorrow.`],
    [`${kind}:ip:${who.ip}`, mine * ADDRESS_FACTOR, `This network has reached today's limit for ${LABEL[kind]}.`],
    ...(who.id
      ? ([[`${kind}:user:${who.id}`, mine, `You've reached today's limit for ${LABEL[kind]}.${who.guest ? ' Sign in for more.' : ''}`]] as [string, number, string][])
      : []),
  ];
  for (const [key, cap, message] of buckets) if ((used.get(key) ?? 0) + units > cap) return message;
  for (const [key] of buckets) used.set(key, (used.get(key) ?? 0) + units);
  return null;
}

async function who(req: Request) {
  const user = await getCurrentUser(req);
  return { id: user.id, guest: isGuest(user), ip: req.ip ?? 'unknown' };
}

/** True if allowed: for features that can carry on without the paid part. */
export async function mayUse(req: Request, kind: Spend, units = 1): Promise<boolean> {
  return take(kind, await who(req), units) === null;
}

/** Throws 429 when today's allowance is used up. */
export async function charge(req: Request, kind: Spend, units = 1): Promise<void> {
  const refused = take(kind, await who(req), units);
  if (refused) throw new HttpError(429, refused);
}

/** For the try-on router, which has its own error shape. */
export const metered = (kind: Spend, units = 1) => (req: Request, res: Response, next: NextFunction) => {
  charge(req, kind, units).then(
    () => next(),
    (err: unknown) => {
      if (!(err instanceof HttpError)) return next(err);
      res.status(err.status).json({ error: { code: err.status === 429 ? 'daily_limit' : 'unauthorized', message: err.message, retryable: false } });
    },
  );
};
