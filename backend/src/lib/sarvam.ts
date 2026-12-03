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

export const REPLY_LANGUAGES = ['en-IN', 'hi-IN', 'pa-IN'] as const;
export type ReplyLanguage = (typeof REPLY_LANGUAGES)[number];

/** Short replies repeat ("Yes?", "Okay."): don't pay to translate them twice. */
const translations = new Map<string, string>();

export async function translate(text: string, to: ReplyLanguage): Promise<string> {
  if (to === 'en-IN') return text;
  const key = `${to}|${text}`;
  const known = translations.get(key);
  if (known) return known;
  const sarvam = configured();
  try {
    const res = await sarvam.text.translate(
      { input: text, source_language_code: 'en-IN', target_language_code: to, model: 'mayura:v1', mode: 'modern-colloquial' },
      REQUEST,
    );
    const out = res.translated_text?.trim();
    if (!out) throw new Error('empty translation');
    if (translations.size > 500) translations.clear();
    translations.set(key, out);
    return out;
  } catch (err) {
    fail('translate that', err);
  }
}

/** Reply text → base64 WAV in the given language. */
export async function speak(text: string, language: ReplyLanguage = 'en-IN'): Promise<string> {
  const sarvam = configured();
  try {
    const res = await sarvam.textToSpeech.convert(
      { text, language_code: language, model: 'bulbul:v3', speaker: VOICE },
      REQUEST,
    );
    if (!res.audios?.length) throw new Error('no audio returned');
    return res.audios.join('');
  } catch (err) {
    fail('speak', err);
  }
}
