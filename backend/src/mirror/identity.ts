/**
 * Stateless pairing.
 *
 * The screen owns a random secret `key` (kept in its localStorage). Everything
 * else is derived from it with HMACs over MIRROR_SECRET, so no table is needed
 * and a server restart changes nothing a user can see:
 *
 *   screenId = sha256(key)[0..16]          public, safe to hand to phones
 *   code     = HMAC(screenId, epoch) → 6 digits   shown on the screen
 *   token    = epoch . HMAC(screenId, epoch)      what a paired phone keeps
 *
 * Bumping `epoch` (the screen's "reset pairing") changes the code and voids
 * every token issued before it.
 *
 * Without MIRROR_SECRET set, a random one is generated per process: pairing
 * still works, but codes change and phones must re-pair after each restart.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const configuredSecret = process.env.MIRROR_SECRET;
export const isSecretStable = Boolean(configuredSecret);
const secret = configuredSecret ?? randomBytes(32).toString('hex');

const hmac = (data: string) => createHmac('sha256', secret).update(data).digest();

export function screenIdFromKey(key: string): string {
  return createHash('sha256').update(key).digest('hex').slice(0, 16);
}

/** `salt` only moves off 0 on the (one-in-a-million) clash between two live screens. */
export function pairingCode(screenId: string, epoch: number, salt = 0): string {
  const n = hmac(`code:${screenId}:${epoch}:${salt}`).readUInt32BE(0) % 1_000_000;
  return n.toString().padStart(6, '0');
}

export function controlToken(screenId: string, epoch: number): string {
  return `${epoch}.${hmac(`ctl:${screenId}:${epoch}`).toString('base64url')}`;
}

/** Returns the epoch the token was issued under, or null if it is forged. */
export function verifyControlToken(screenId: string, token: string): number | null {
  const [epochPart, sig] = token.split('.');
  const epoch = Number(epochPart);
  if (!Number.isInteger(epoch) || epoch < 0 || !sig) return null;

  const expected = Buffer.from(controlToken(screenId, epoch));
  const given = Buffer.from(token);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  return epoch;
}
