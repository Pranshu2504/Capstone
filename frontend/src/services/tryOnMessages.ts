import { TRYON_UNAVAILABLE } from '@/screen/providers/messages';

/** Failures about our account with the try-on service: nothing the person using the app can act on. */
const ACCOUNT_CODES = /daily_limit|OutOfCredits|UnauthorizedAccess|RateLimit|ConcurrencyLimit|TooMany/i;
const ACCOUNT_WORDS = /fashn|ikawn|decart|livekit|credits?\b|api[ _-]?key|_KEY\b|limit/i;

/** An error from the try-on service, as it may be shown on screen. */
export function publicTryOnMessage(message: string, code = ''): string {
  if (ACCOUNT_CODES.test(code) || ACCOUNT_WORDS.test(message)) {
    console.warn('[tryon]', code, message);
    return TRYON_UNAVAILABLE;
  }
  return message;
}
