import { Router } from 'express';
import { z } from 'zod';

import { guestHandle } from '../lib/currentUser.js';
import { asyncHandler, HttpError } from '../lib/http.js';
import { prisma } from '../lib/prisma.js';
import { serializeUser } from '../lib/serializers.js';
import { isAuthConfigured, supabaseAdmin } from '../lib/supabaseAdmin.js';

export const authRouter = Router();

const syncSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
});

/** Turns a name/email into a unique "@handle", e.g. "@jane.doe", then "@jane.doe2". */
async function nextHandle(seed: string): Promise<string> {
  const base =
    seed
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '.')
      .replace(/^\.+|\.+$/g, '') || 'user';
  let handle = `@${base}`;
  let suffix = 1;
  while (await prisma.user.findUnique({ where: { handle }, select: { id: true } })) {
    suffix += 1;
    handle = `@${base}${suffix}`;
  }
  return handle;
}

/**
 * Creates (or fetches) the local profile row for the calling Supabase user.
 * The client calls this once right after sign-up, before the Interview
 * screen; it's a cheap idempotent upsert keyed by supabaseId, so calling it
 * again on sign-in is harmless.
 */
authRouter.post(
  '/sync',
  asyncHandler(async (req, res) => {
    if (!isAuthConfigured || !supabaseAdmin) {
      throw new HttpError(503, 'Authentication is not configured on this server.');
    }

    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : undefined;
    if (!token) throw new HttpError(401, 'Missing bearer token.');

    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !data.user) throw new HttpError(401, 'Invalid or expired session.');

    const existing = await prisma.user.findUnique({ where: { supabaseId: data.user.id } });
    if (existing) {
      // Keep the address current (it can change, or arrive later from Google).
      const email = data.user.email ?? null;
      const fresh = email && email !== existing.email
        ? await prisma.user.update({ where: { id: existing.id }, data: { email } }).catch(() => existing)
        : existing;
      res.json(serializeUser(fresh));
      return;
    }

    const parsed = syncSchema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, 'Invalid body', parsed.error.flatten());

    const email = data.user.email ?? null;
    // Email sign-up sends the name it asked for; Google supplies full_name.
    const meta = (data.user.user_metadata ?? {}) as { name?: string; full_name?: string };
    const name = (parsed.data.name || meta.name || meta.full_name || email?.split('@')[0] || 'ZORA member').slice(0, 80);

    // A profile already holding this (verified) address belongs to this person:
    // e.g. the auth account was deleted and re-created. Re-attach it rather than
    // leaving them unable to ever get a profile.
    const verified = Boolean(data.user.email_confirmed_at);
    if (email && verified) {
      const byEmail = await prisma.user.findUnique({ where: { email } });
      if (byEmail) {
        const linked = await prisma.user.update({ where: { id: byEmail.id }, data: { supabaseId: data.user.id } });
        res.json(serializeUser(linked));
        return;
      }
    }

    const handle = await nextHandle(name);

    // A guest who signs up keeps the closet they built: their guest profile becomes the account.
    const asGuest = guestHandle(req);
    const guest = asGuest ? await prisma.user.findUnique({ where: { handle: asGuest } }) : null;
    if (guest && !guest.supabaseId) {
      const emailTaken = email ? await prisma.user.findUnique({ where: { email }, select: { id: true } }) : null;
      if (!emailTaken) {
        const claimed = await prisma.user.updateMany({
          where: { id: guest.id, supabaseId: null },
          data: { name, handle, email, supabaseId: data.user.id },
        });
        if (claimed.count) {
          res.status(201).json(serializeUser(await prisma.user.findUniqueOrThrow({ where: { id: guest.id } })));
          return;
        }
      }
    }
    try {
      const created = await prisma.user.create({
        data: { name, handle, email, supabaseId: data.user.id, moodKeywords: [], palette: [] },
      });
      res.status(201).json(serializeUser(created));
    } catch (err) {
      // Two syncs for the same new account at once: the other one created it.
      if ((err as { code?: string }).code !== 'P2002') throw err;
      const winner = await prisma.user.findUnique({ where: { supabaseId: data.user.id } });
      if (!winner) throw new HttpError(409, 'That email is already used by another profile.');
      res.json(serializeUser(winner));
    }
  }),
);
