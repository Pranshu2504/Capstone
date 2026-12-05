/**
 * What people see when live try-on can't run. Provider names, keys, balances
 * and limits are for the console, never the mirror or the phone.
 */
export const TRYON_UNAVAILABLE = "Try-on isn't available right now.";

/** The session opened, or tried to, but no dressed picture ever arrived. */
export const TRYON_DID_NOT_START = "Try-on didn't start. Pick the garment again.";

/** Live try-on is paid: a mirror paired with a guest closet, or not paired, cannot start it. */
export const SIGN_IN_FOR_LIVE = "Sign in to ZORA on your phone and pair this mirror to use live try-on.";

/** A message written for the person in front of the mirror; safe to show as is. */
export class ShownError extends Error {}

/** Names and jargon from the services behind try-on, which must never reach a screen. */
const BEHIND_THE_SCENES = /ikawn|decart|livekit|lucy|\bsdk\b|webrtc|api[ _-]?key|token|balance|credits?\b/i;

/**
 * The text to show for a try-on failure. Only messages we wrote (ShownError)
 * get through; anything a provider or its SDK raised is logged and replaced.
 */
export function publicError(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  if (err instanceof ShownError && !BEHIND_THE_SCENES.test(text)) return text;
  console.warn('[tryon]', text);
  return TRYON_UNAVAILABLE;
}

/** Last check on any text bound for the mirror or the phone. */
export function publicText(text: string): string {
  if (!BEHIND_THE_SCENES.test(text)) return text;
  console.warn('[tryon]', text);
  return TRYON_UNAVAILABLE;
}
