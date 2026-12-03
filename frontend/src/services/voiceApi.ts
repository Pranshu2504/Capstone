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

export const sendCommand = (text: string, history: VoiceTurn[]) =>
  api.post<VoiceCommand>('/api/voice/command', {
    text: text.slice(0, 500),
    today: localISODate(),
    history: history.map((t) => ({ role: t.role, text: t.text.slice(0, 600) })),
  });

export const speakText = async (text: string) => (await api.post<{ audio: string }>('/api/voice/speak', { text: text.slice(0, 600) })).audio;
