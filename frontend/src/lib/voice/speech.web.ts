/**
 * The free voice engine: the browser's own speech recognition and voices. No
 * key, no per-use cost. Chrome, Edge, Safari and Android Chrome have it;
 * Firefox does not.
 */
import type { Heard, Recognizer } from './session';
import { parseWake } from './wake';

type Result = { isFinal: boolean; length: number; [i: number]: { transcript: string } };
interface Engine {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { resultIndex: number; results: { length: number; [i: number]: Result } }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  abort(): void;
}

const EngineClass = (): (new () => Engine) | undefined => {
  if (typeof window === 'undefined') return undefined;
  const w = window as unknown as { SpeechRecognition?: new () => Engine; webkitSpeechRecognition?: new () => Engine };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

export const freeSpeechSupported = Boolean(EngineClass());

export function createRecognizer(): Recognizer {
  const Class = EngineClass();
  if (!Class) throw new Error("This browser has no built-in speech recognition. Use Chrome, Edge or Safari.");
  const engine = new Class();
  engine.lang = 'en-IN';
  // Android's continuous mode repeats itself; one phrase at a time works there.
  engine.continuous = !/Android/i.test(navigator.userAgent);
  engine.interimResults = true;
  engine.maxAlternatives = 3;
  return {
    start(heard: Heard) {
      engine.onresult = (e) => {
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const result = e.results[i];
          const options = Array.from({ length: result.length }, (_, n) => result[n].transcript);
          // Take the reading that has the name in it, if any: it is often the second guess.
          heard.onText(options.find((o) => parseWake(o).woke) ?? options[0], result.isFinal);
        }
      };
      engine.onend = () => heard.onEnd();
      engine.onerror = (e) => heard.onError(e.error);
      engine.start();
    },
    stop() {
      engine.onresult = engine.onend = engine.onerror = null;
      engine.abort();
    },
  };
}

let finish: (() => void) | null = null;

export function hush(): void {
  window.speechSynthesis?.cancel();
  finish?.();
  finish = null;
}

function voiceFor(language: string): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  const exact = voices.filter((v) => v.lang.replace('_', '-').toLowerCase() === language.toLowerCase());
  const near = exact.length ? exact : voices.filter((v) => v.lang.slice(0, 2) === language.slice(0, 2));
  return near.find((v) => /female|veena|heera|neerja|swara|raveena/i.test(v.name)) ?? near.find((v) => v.localService) ?? near[0];
}

/** Speaks with the device's voice. Resolves when done or interrupted. */
export function say(text: string, language = 'en-IN'): Promise<void> {
  hush();
  const synth = window.speechSynthesis;
  if (!synth || !text) return Promise.resolve();
  // Sentence by sentence: some browsers cut long utterances off part way.
  const parts = text.match(/[^.!?]+[.!?]*/g)?.map((p) => p.trim()).filter(Boolean) ?? [text];
  return new Promise((resolve) => {
    let over = false;
    const done = () => {
      if (over) return;
      over = true;
      clearTimeout(limit);
      resolve();
    };
    const limit = setTimeout(done, Math.min(40_000, 4000 + text.length * 110));
    finish = done;
    parts.forEach((part, i) => {
      const u = new SpeechSynthesisUtterance(part);
      u.lang = language;
      const voice = voiceFor(language);
      if (voice) u.voice = voice;
      u.rate = 1.05;
      if (i === parts.length - 1) u.onend = u.onerror = done;
      synth.speak(u);
    });
  });
}

let audio: AudioContext | null = null;

/** Two soft notes: "I'm listening". */
export function chime(): void {
  try {
    audio ??= new AudioContext();
    void audio.resume();
    [660, 990].forEach((frequency, i) => {
      const at = audio!.currentTime + i * 0.09;
      const tone = audio!.createOscillator();
      const volume = audio!.createGain();
      tone.frequency.value = frequency;
      volume.gain.setValueAtTime(0.0001, at);
      volume.gain.exponentialRampToValueAtTime(0.12, at + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
      tone.connect(volume).connect(audio!.destination);
      tone.start(at);
      tone.stop(at + 0.18);
    });
  } catch {
    /* no sound is fine */
  }
}

let lock: { release(): Promise<void> } | null = null;
let wanted = false;

/** Keeps the screen on while hands-free: browsers stop listening when it sleeps. */
export function keepAwake(on: boolean): void {
  wanted = on;
  const api = (navigator as unknown as { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock;
  if (!api) return;
  if (!on) {
    void lock?.release().catch(() => {});
    lock = null;
    return;
  }
  void api
    .request('screen')
    .then((l) => {
      if (wanted) lock = l;
      else void l.release();
    })
    .catch(() => {});
}
