import type { ReplyLanguage } from '@/services/voiceApi';

/** Common Hindi words as people type or say them in Latin letters ("aaj kya pehnu"). */
const HINGLISH =
  /\b(kya|kyaa|hai|hain|mujhe|mujhko|mera|meri|mere|aaj|kal|kaise|kaisa|kaisi|kapde|kapda|pehnu|pehnoon|pehen|pehno|pehnke|chahiye|batao|bataiye|bata|dikhao|dikha|kaunsa|kaunsi|kaun|accha|acha|achha|theek|thik|haan|nahi|nahin|aur|liye|wala|wali|karo|abhi|thoda|bahut|yaar|jaana|jana|shaadi|kuch)\b/gi;

/** The language to answer in: Hindi when the request was Hindi (in Devanagari or Latin letters). */
export function replyLanguageFor(request: string): ReplyLanguage {
  if (/[ऀ-ॿ]/.test(request)) return 'hi-IN';
  const words = request.toLowerCase().match(/[a-z']+/g) ?? [];
  const hindi = request.match(HINGLISH)?.length ?? 0;
  return hindi >= 2 || (hindi === 1 && words.length <= 3) ? 'hi-IN' : 'en-IN';
}
