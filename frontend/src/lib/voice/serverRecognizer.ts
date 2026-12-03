/** The optional paid engine (Sarvam, through our server), shaped like the free one. */
import { transcribeClip } from '@/services/voiceApi';
import { openMic, type Mic } from './mic';
import type { Recognizer } from './session';

export function createServerRecognizer(): Recognizer {
  let mic: Mic | null = null;
  let stopped = false;
  return {
    start(heard) {
      openMic({
        onStart: () => {},
        onPhrase: (wav) => {
          transcribeClip(wav)
            .then((text) => !stopped && heard.onText(text, true))
            .catch(() => !stopped && heard.onError('network'));
        },
      })
        .then((m) => {
          if (stopped) m.stop();
          else mic = m;
        })
        .catch((err: Error) => !stopped && heard.onError(/microphone for ZORA/.test(err.message) ? 'not-allowed' : 'audio-capture'));
    },
    stop() {
      stopped = true;
      mic?.stop();
    },
  };
}
