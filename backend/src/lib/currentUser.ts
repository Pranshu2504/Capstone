import { createHash } from 'node:crypto';
import type { User } from '@prisma/client';
import type { Request } from 'express';

import { HttpError } from './http.js';
import { prisma } from './prisma.js';
import { isAuthConfigured, supabaseAdmin } from './supabaseAdmin.js';

/**
 * Who is asking. Two kinds of visitor, each with their own private closet:
 *
 *   - signed in: a Supabase bearer token, mapped to the account;
 *   - guest: a long random key the app creates on the device and sends as
 *     X-Guest-Key. Only a hash of it is stored.
 *
 * A request with neither gets nothing: there is no shared fallback account.
 */
const GUEST_PREFIX = '@guest.';
const GUEST_KEY = /^[A-Za-z0-9_-]{32,128}$/;

export const isGuest = (user: Pick<User, 'handle' | 'supabaseId'>) => !user.supabaseId && user.handle.startsWith(GUEST_PREFIX);

export function guestHandle(req: Request): string | null {
  const key = req.get('x-guest-key');
  return key && GUEST_KEY.test(key) ? `${GUEST_PREFIX}${createHash('sha256').update(key).digest('hex').slice(0, 24)}` : null;
}

/** New guest closets per address per hour, so the table can't be flooded. */
const created = new Map<string, number[]>();
function allowNewGuest(ip: string): boolean {
  const now = Date.now();
  const recent = (created.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= 30) return false;
  if (created.size > 5000) created.clear();
  created.set(ip, [...recent, now]);
  return true;
}

const cache = new WeakMap<Request, Promise<User>>();

export function getCurrentUser(req: Request): Promise<User> {
  let user = cache.get(req);
  if (!user) {
    user = resolve(req);
    cache.set(req, user);
  }
  return user;
}

/** The caller if the route already looked them up, without looking up (or creating) anyone. */
export function resolvedUser(req: Request): Promise<User> | undefined {
  return cache.get(req);
}

async function resolve(req: Request): Promise<User> {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : undefined;

  if (token) {
    if (!isAuthConfigured || !supabaseAdmin) {
      throw new HttpError(503, 'Authentication is not configured on this server.');
    }
    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !data.user) {
      throw new HttpError(401, 'Invalid or expired session.');
    }
    const user = await prisma.user.findUnique({ where: { supabaseId: data.user.id } });
    if (!user) {
      throw new HttpError(404, 'No profile for this account yet — call /api/auth/sync first.');
    }
    return user;
  }

  const handle = guestHandle(req);
  if (!handle) throw new HttpError(401, 'Open ZORA in the app to continue (refresh the page if it is already open).');
  const existing = await prisma.user.findUnique({ where: { handle } });
  if (existing) {
    if (existing.supabaseId) throw new HttpError(401, 'Please sign in again.');
    return existing;
  }
  if (!allowNewGuest(req.ip ?? 'unknown')) throw new HttpError(429, 'Too many new visitors from this network. Try again later.');
  try {
    return await prisma.user.create({ data: { handle, name: 'Guest', moodKeywords: [], palette: [] } });
  } catch (err) {
    // The app's first requests arrive together; another one created the closet first.
    if ((err as { code?: string }).code !== 'P2002') throw err;
    return prisma.user.findUniqueOrThrow({ where: { handle } });
  }
}
