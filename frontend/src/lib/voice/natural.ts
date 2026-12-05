/** Native build: ZORA's natural voice plays in the web app only. */
import type { ReplyLanguage } from '@/services/voiceApi';

export { replyLanguageFor } from './language';
export function hushNatural(): void {}
export async function speakNatural(_text: string, _language: ReplyLanguage, _onStart: (spoken: string) => void): Promise<boolean> {
  throw new Error('Natural voice works in the web app.');
}
