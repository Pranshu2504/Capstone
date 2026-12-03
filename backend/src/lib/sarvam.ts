/**
 * Sarvam gives the voice agent its ears and voice: speech to text (any of the
 * supported Indian languages, returned as English) and spoken replies. The key
 * stays on the server.
 */
import { SarvamAIClient } from 'sarvamai';

import { env } from './env.js';
import { HttpError } from './http.js';

export const isSpeechConfigured = Boolean(env.sarvamApiKey);

const client = env.sarvamApiKey
  ? new SarvamAIClient({ apiSubscriptionKey: env.sarvamApiKey, ...(env.sarvamBaseUrl ? { baseUrl: env.sarvamBaseUrl } : {}) })
  : null;

const REQUEST = { timeoutInSeconds: 20, maxRetries: 1 };
const VOICE = 'priya';

function configured(): SarvamAIClient {
  if (!client) throw new HttpError(503, 'Voice is not set up yet: add SARVAM_API_KEY on the server.');
  return client;
}

function fail(what: string, err: unknown): never {
  const status = (err as { statusCode?: number }).statusCode;
  console.error(`[sarvam] ${what} failed:`, status ?? '', err instanceof Error ? err.message.slice(0, 300) : err);
  if (status === 401 || status === 403) throw new HttpError(502, 'Sarvam rejected the API key.');
  if (status === 429) throw new HttpError(429, 'Voice is busy or out of Sarvam credits. Try again shortly.');
  throw new HttpError(502, `Sarvam couldn't ${what} just now.`);
}

/** One short utterance (WAV) → English text. */
export async function transcribe(audio: Buffer): Promise<string> {
  const sarvam = configured();
  try {
    const res = await sarvam.speechToText.transcribe(
      {
        file: new File([new Uint8Array(audio)], 'speech.wav', { type: 'audio/wav' }),
        model: 'saaras:v4',
        mode: 'translate',
        language_code: 'unknown',
        keyterms: ['ZORA', 'Hey ZORA'],
      },
      REQUEST,
    );
    return (res.transcript ?? '').trim();
  } catch (err) {
    fail('hear that', err);
  }
}

/** Reply text → base64 WAV. */
export async function speak(text: string): Promise<string> {
  const sarvam = configured();
  try {
    const res = await sarvam.textToSpeech.convert(
      { text, language_code: 'en-IN', model: 'bulbul:v3', speaker: VOICE },
      REQUEST,
    );
    if (!res.audios?.length) throw new Error('no audio returned');
    return res.audios.join('');
  } catch (err) {
    fail('speak', err);
  }
}
