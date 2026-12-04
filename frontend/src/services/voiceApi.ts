import { api, getAuthToken } from '@/api/client';
import { resilientFetch } from '@/api/resilientFetch';
import type { VoiceCommand, VoiceTurn } from '@/api/types';
import { API_BASE_URL } from '@/config/api';
import { identityHeaders } from '@/lib/identity';
import { localISODate } from '@/lib/dates';

export async function transcribeClip(wav: Blob): Promise<string> {
  const res = await resilientFetch(`${API_BASE_URL}/api/voice/listen`, async () => {
    const form = new FormData();
    (form.append as (n: string, v: unknown, f?: string) => void)('audio', wav, 'speech.wav');
    return { method: 'POST', body: form, headers: { Accept: 'application/json', ...(await identityHeaders(getAuthToken())) } };
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Couldn't hear that (${res.status}).`);
  return String(body.transcript ?? '');
}

export const sendCommand = (text: string, history: VoiceTurn[], lastItemIds: string[] = []) =>
  api.post<VoiceCommand>('/api/voice/command', {
    text: text.slice(0, 500),
    today: localISODate(),
    lastItemIds: lastItemIds.slice(0, 8),
    history: history.map((t) => ({ role: t.role, text: t.text.slice(0, 600) })),
  });

export const REPLY_LANGUAGES = [
  { code: 'en-IN', label: 'English' },
  { code: 'hi-IN', label: 'हिन्दी' },
  { code: 'pa-IN', label: 'ਪੰਜਾਬੀ' },
] as const;
export type ReplyLanguage = (typeof REPLY_LANGUAGES)[number]['code'];

/** The reply as audio, with the words actually spoken (translated if asked). */
export const speakText = (text: string, language: ReplyLanguage) =>
  api.post<{ audio: string; text: string }>('/api/voice/speak', { text: text.slice(0, 600), language });
