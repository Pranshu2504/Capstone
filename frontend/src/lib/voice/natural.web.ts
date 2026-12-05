/**
 * ZORA's natural voice: Sarvam's speech through our server (/api/voice/speak),
 * in English or Hindi. Used when the server has a Sarvam key; the browser's
 * own voice is the fallback when it can't be reached.
 */
import { speakText, type ReplyLanguage } from '@/services/voiceApi';

export { replyLanguageFor } from './language';

let turn = 0;
let playing: { audio: HTMLAudioElement; finish: () => void } | null = null;

/** Stops the natural voice at once, including a reply still on its way. */
export function hushNatural(): void {
  turn++;
  const p = playing;
  playing = null;
  if (p) {
    p.audio.pause();
    p.finish();
  }
}

/**
 * Speaks `text` in `language`. `onStart` gets the words actually spoken
 * (translated when the language is Hindi) as the audio begins. Resolves false
 * if it was stopped before speaking; throws if it could not speak at all.
 */
export async function speakNatural(text: string, language: ReplyLanguage, onStart: (spoken: string) => void): Promise<boolean> {
  hushNatural();
  const mine = turn;
  if (typeof Audio === 'undefined') throw new Error('No audio playback here.');
  const reply = await speakText(text, language);
  if (mine !== turn) return false;
  if (!reply.audio) throw new Error('No audio came back.');
  const audio = new Audio(`data:audio/wav;base64,${reply.audio}`);
  await new Promise<void>((resolve, reject) => {
    const finish = () => {
      audio.onended = audio.onerror = null;
      if (playing?.audio === audio) playing = null;
      resolve();
    };
    playing = { audio, finish };
    audio.onended = finish;
    audio.onerror = () => {
      if (playing?.audio === audio) playing = null;
      reject(new Error("Couldn't play the reply."));
    };
    audio.play().then(
      () => onStart(reply.text || text),
      (err: unknown) => {
        if (playing?.audio === audio) playing = null;
        reject(err);
      },
    );
  });
  // It spoke, all of it or until someone cut it off.
  return true;
}
