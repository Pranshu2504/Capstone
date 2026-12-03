/**
 * Wire protocol between the phone app (controller), the relay (this server)
 * and the mirror display (screen).
 *
 *   controller ──command──► relay ──command──► screen
 *   controller ◄──reply──── relay ◄──reply──── screen
 *   controller ◄──state──── relay ◄──state──── screen
 *
 * Every socket's first message is a `hello`. The relay validates commands
 * here so the screen can trust whatever reaches it; screen state is passed
 * through as an opaque object (the screen is the authority on its own state).
 *
 * The frontend keeps a copy of these types in frontend/src/mirror/protocol.ts.
 * Change both together.
 */
import { z } from 'zod';

/**
 * Images may be http(s) URLs, data: URIs (a photo picked on the phone), or a
 * path to a garment photo this backend serves itself (/uploads/…, used when
 * Supabase storage is not configured). The screen resolves such paths against
 * its own API base, since the phone's base (e.g. 10.0.2.2 on an emulator) may
 * mean nothing to the monitor.
 */
const imageRef = z
  .string()
  .max(6_000_000)
  .refine(
    (s) =>
      /^https?:\/\//i.test(s) ||
      /^data:image\/[a-z+.-]+;base64,/i.test(s) ||
      (/^\/uploads\/[\w./-]+$/.test(s) && !s.includes('..')),
    { message: 'image must be an http(s) URL, a data:image URI or an /uploads/ path' },
  );

export const garmentSchema = z.object({
  id: z.string().max(100).optional(),
  name: z.string().min(1).max(200),
  /** Wardrobe category, e.g. "Tops", "Bottoms", "Dresses", "Outerwear". */
  category: z.string().max(60).optional(),
  colorName: z.string().max(60).optional(),
  fabric: z.string().max(60).optional(),
  description: z.string().max(500).optional(),
  imageUrl: imageRef.optional(),
  /** A fit warning to show alongside the try-on. */
  warning: z.string().max(300).optional(),
});
export type Garment = z.infer<typeof garmentSchema>;

export const outfitCardSchema = z.object({
  headline: z.string().max(200),
  subhead: z.string().max(300).optional(),
  reasoning: z.array(z.string().max(300)).max(8).optional(),
  items: z
    .array(garmentSchema.pick({ id: true, name: true, category: true, imageUrl: true }))
    .max(8),
});
export type OutfitCard = z.infer<typeof outfitCardSchema>;

export const commandSchema = z.discriminatedUnion('action', [
  /** Wake the mirror: camera on. A Decart session opens with the first try-on. */
  z.object({ action: z.literal('session.start') }),
  /** Close the Decart session and camera; back to the idle screen. */
  z.object({ action: z.literal('session.stop') }),
  /** idle = clock/weather/outfit card; mirror = live camera, no try-on. */
  z.object({ action: z.literal('view'), view: z.enum(['idle', 'mirror']) }),
  /** Put a garment on the person in front of the screen. Starts a session if needed. */
  z.object({
    action: z.literal('tryon.garment'),
    garment: garmentSchema,
    prompt: z.string().max(500).optional(),
  }),
  /**
   * Several garments worn at once (e.g. a shirt and trousers). Providers take
   * one reference image, so the screen stitches the photos into one outfit
   * image before sending it.
   */
  z.object({
    action: z.literal('tryon.outfit'),
    garments: z.array(garmentSchema).min(2).max(4),
    prompt: z.string().max(500).optional(),
  }),
  /** Free-text try-on, e.g. "a red leather jacket with a zip front". */
  z.object({ action: z.literal('tryon.prompt'), prompt: z.string().min(1).max(500) }),
  /** Drop the garment and show the plain camera. */
  z.object({ action: z.literal('tryon.clear') }),
  z.object({ action: z.literal('outfit.show'), outfit: outfitCardSchema }),
  z.object({ action: z.literal('outfit.hide') }),
  /** Grab the current frame; the reply carries it as a JPEG data URI. */
  z.object({ action: z.literal('snapshot') }),
  /** Keep what's on screen now, to compare with another look (the last two are kept). */
  z.object({ action: z.literal('compare.keep'), label: z.string().trim().max(80).optional() }),
  z.object({ action: z.literal('compare.show') }),
  z.object({ action: z.literal('compare.hide') }),
  /** New pairing code; every paired phone is disconnected and must pair again. */
  z.object({ action: z.literal('pairing.reset') }),
]);
export type MirrorCommand = z.infer<typeof commandSchema>;

const name = z.string().trim().min(1).max(60);

export const helloSchema = z.discriminatedUnion('role', [
  z.object({
    type: z.literal('hello'),
    role: z.literal('screen'),
    /** Secret the screen generates once and keeps in localStorage. */
    key: z.string().min(32).max(128),
    /** Bumped by the screen to revoke every existing pairing. */
    epoch: z.number().int().min(0).max(1_000_000),
    name: name.optional(),
  }),
  z.object({
    type: z.literal('hello'),
    role: z.literal('controller'),
    name: name.optional(),
    /** First pairing: the 6-digit code shown on the screen. */
    code: z
      .string()
      .regex(/^\d{6}$/)
      .optional(),
    /** Reconnecting: what the relay handed back in `paired`. */
    screenId: z.string().regex(/^[a-f0-9]{16}$/).optional(),
    token: z.string().max(200).optional(),
  }),
]);

export const screenMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('state'), state: z.record(z.unknown()) }),
  z.object({
    type: z.literal('reply'),
    to: z.string(),
    reqId: z.string().max(64),
    ok: z.boolean(),
    error: z.string().max(500).optional(),
    data: z.unknown().optional(),
  }),
  z.object({ type: z.literal('ping') }),
]);

export const controllerMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('command'), reqId: z.string().max(64), command: commandSchema }),
  z.object({ type: z.literal('ping') }),
]);

/** Application close codes (4000–4999 are free for app use). */
export const CloseCode = {
  BadHello: 4000,
  UnknownCode: 4004,
  BadToken: 4001,
  PairingRevoked: 4003,
  Replaced: 4009,
  HelloTimeout: 4008,
} as const;
