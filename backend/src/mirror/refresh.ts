import type { NextFunction, Request, Response } from 'express';

import { resolvedUser } from '../lib/currentUser.js';
import { prisma } from '../lib/prisma.js';
import { notifyScreen } from './hub.js';

/**
 * Tells every mirror linked to an account to reload its data now, instead of
 * on its next 10-minute poll. Bursts (a phone saving several pieces) collapse
 * into one refresh.
 */
const pending = new Map<string, ReturnType<typeof setTimeout>>();

export function refreshScreensFor(userId: string): void {
  clearTimeout(pending.get(userId));
  pending.set(
    userId,
    setTimeout(() => {
      pending.delete(userId);
      prisma.mirrorScreen
        .findMany({ where: { userId }, select: { screenId: true } })
        .then((rows) => rows.forEach((r) => notifyScreen(r.screenId, { type: 'refresh' })))
        .catch((err) => console.warn('[mirror] refresh:', err instanceof Error ? err.message : err));
    }, 1500),
  );
}

/** After a successful write by a signed-in user (or guest), refresh their mirror. */
export function refreshScreensAfterWrite(req: Request, res: Response, next: NextFunction): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.once('finish', () => {
      if (res.statusCode >= 400) return;
      // Only when the route itself identified the caller: never look anyone up from here.
      resolvedUser(req)
        ?.then((u) => refreshScreensFor(u.id))
        .catch(() => {});
    });
  }
  next();
}
