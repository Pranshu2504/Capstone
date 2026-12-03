import type { Request } from 'express';
import { Router } from 'express';
import multer from 'multer';

import { getCurrentUser } from '../lib/currentUser.js';
import { asyncHandler, HttpError } from '../lib/http.js';
import { prisma } from '../lib/prisma.js';
import { isAuthConfigured } from '../lib/supabaseAdmin.js';
import { deleteGarmentPhoto, signGarmentPhotos, uploadGarmentPhoto } from '../lib/wardrobeStorage.js';
import { notifyScreen } from '../mirror/hub.js';

/**
 * The profile face photo the mirror uses to pick its owner out of a group.
 * Only the photo is stored; recognition runs in the mirror's browser.
 */
export const faceRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 6 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) return cb(null, true);
    cb(new HttpError(400, 'Use a JPEG, PNG or WebP photo.'));
  },
});

/** A face is never saved to the shared guest account. */
async function signedInUser(req: Request) {
  if (isAuthConfigured && !req.headers.authorization) throw new HttpError(401, 'Sign in to add your face photo.');
  return getCurrentUser(req);
}

async function view(path: string | null) {
  if (!path) return { image: null };
  return { image: (await signGarmentPhotos([path])).get(path) ?? null };
}

/** Linked mirrors reload at once, so a new or removed face applies straight away. */
async function refreshScreens(userId: string) {
  const screens = await prisma.mirrorScreen.findMany({ where: { userId }, select: { screenId: true } });
  for (const s of screens) notifyScreen(s.screenId, { type: 'refresh' });
}

faceRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const user = await signedInUser(req);
    res.set('Cache-Control', 'no-store').json(await view(user.faceImagePath));
  }),
);

faceRouter.post(
  '/',
  upload.single('photos'),
  asyncHandler(async (req, res) => {
    const user = await signedInUser(req);
    if (!req.file) throw new HttpError(400, 'Choose a photo.');
    const path = await uploadGarmentPhoto({ userId: user.id, buffer: req.file.buffer, mimeType: req.file.mimetype });
    await prisma.user.update({ where: { id: user.id }, data: { faceImagePath: path } });
    await deleteGarmentPhoto(user.faceImagePath);
    await refreshScreens(user.id);
    res.status(201).json(await view(path));
  }),
);

faceRouter.delete(
  '/',
  asyncHandler(async (req, res) => {
    const user = await signedInUser(req);
    await prisma.user.update({ where: { id: user.id }, data: { faceImagePath: null } });
    await deleteGarmentPhoto(user.faceImagePath);
    await refreshScreens(user.id);
    res.json({ image: null });
  }),
);
