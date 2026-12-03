import { Router } from 'express';
import { z } from 'zod';
import { getCurrentUser } from '../lib/currentUser.js';
import { asyncHandler, HttpError } from '../lib/http.js';
import { prisma } from '../lib/prisma.js';
import { serializeUser } from '../lib/serializers.js';
import { PROFILE_OPTIONS as O } from '../lib/profileOptions.js';
import { parseDate } from '../lib/dates.js';

export const userRouter = Router();

userRouter.get(
  '/me',
  asyncHandler(async (req, res) => {
    const user = await getCurrentUser(req);
    res.json(serializeUser(user));
  }),
);

const patchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  moodKeywords: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
  palette: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).max(12).optional(),
  favoritesBrand: z.string().trim().max(80).nullable().optional(),
  lifestyle: z.array(z.string().trim().min(1).max(40)).max(12).optional(),

  // Profile setup. null clears a field (everything here is optional).
  shopsFor: z.enum(O.shopsFor).nullable().optional(),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  heightCm: z.number().int().min(90).max(250).nullable().optional(),
  weightKg: z.number().int().min(25).max(300).nullable().optional(),
  chestCm: z.number().int().min(60).max(180).nullable().optional(),
  waistCm: z.number().int().min(45).max(180).nullable().optional(),
  fitPreference: z.enum(O.fitPreference).nullable().optional(),
  topSize: z.string().trim().max(12).nullable().optional(),
  bottomSize: z.string().trim().max(12).nullable().optional(),
  shoeSize: z.string().trim().max(12).nullable().optional(),
  occupation: z.enum(O.occupation).nullable().optional(),
  dressCode: z.enum(O.dressCode).nullable().optional(),
  occasions: z.array(z.enum(O.occasions)).max(O.occasions.length).optional(),
  relationshipStatus: z.enum(O.relationshipStatus).nullable().optional(),
  city: z.string().trim().max(60).nullable().optional(),
  temperatureFeel: z.enum(O.temperatureFeel).nullable().optional(),
  skinUndertone: z.enum(O.skinUndertone).nullable().optional(),
  avoid: z.array(z.enum(O.avoid)).max(O.avoid.length).optional(),
  /** true when the person finishes profile setup. */
  profileCompleted: z.boolean().optional(),
});

/** Birthdays must be real dates for someone at least 10 years old. */
function checkBirthDate(value: string | null | undefined): Date | null | undefined {
  if (value === undefined || value === null) return value;
  const d = parseDate(value);
  const tenYearsAgo = new Date();
  tenYearsAgo.setUTCFullYear(tenYearsAgo.getUTCFullYear() - 10);
  if (d.getUTCFullYear() < 1900 || d > tenYearsAgo) throw new HttpError(400, 'Enter a real date of birth.');
  return d;
}

// Saves the Interview screen's answers onto the signed-in user's profile.
userRouter.patch(
  '/me',
  asyncHandler(async (req, res) => {
    const parsed = patchSchema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, 'Invalid body', parsed.error.flatten());

    const user = await getCurrentUser(req);
    const { profileCompleted, birthDate, ...rest } = parsed.data;
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        ...rest,
        ...(birthDate !== undefined ? { birthDate: checkBirthDate(birthDate) } : {}),
        ...(profileCompleted ? { profileCompletedAt: user.profileCompletedAt ?? new Date() } : {}),
      },
    });
    res.json(serializeUser(updated));
  }),
);
