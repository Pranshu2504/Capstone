import { downsample, encodeWav, Segmenter, TARGET_RATE } from './audio';

export interface Mic {
  stop(): void;
  /** While paused nothing is captured (used while ZORA is talking). */
  pause(paused: boolean): void;
}

export const micSupported =
  typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && typeof window.AudioContext !== 'undefined';

export async function openMic(handlers: { onPhrase: (wav: Blob) => void; onStart?: () => void }): Promise<Mic> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (err) {
    const name = (err as { name?: string }).name;
    throw new Error(name === 'NotAllowedError' ? 'Allow the microphone for ZORA in your browser settings.' : 'No microphone is available.');
  }
  const context = new AudioContext();
  // A page restored without a tap starts its audio suspended; the first touch wakes it.
  const wake = () => void context.resume().catch(() => {});
  window.addEventListener('pointerdown', wake);
  wake();

  const source = context.createMediaStreamSource(stream);
  const node = context.createScriptProcessor(2048, 1, 1);
  const segmenter = new Segmenter(
    context.sampleRate,
    (samples) => handlers.onPhrase(new Blob([encodeWav(downsample(samples, context.sampleRate), TARGET_RATE)], { type: 'audio/wav' })),
    handlers.onStart,
  );
  let paused = false;
  node.onaudioprocess = (e) => {
    if (!paused && !document.hidden) segmenter.push(e.inputBuffer.getChannelData(0));
    else segmenter.reset();
  };
  source.connect(node);
  node.connect(context.destination);

  return {
    pause(value) {
      paused = value;
      if (value) segmenter.reset();
    },
    stop() {
      window.removeEventListener('pointerdown', wake);
      node.onaudioprocess = null;
      node.disconnect();
      source.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      void context.close().catch(() => {});
    },
  };
}

let current: { audio: HTMLAudioElement; done: () => void } | null = null;

export function stopSpeech(): void {
  current?.audio.pause();
  current?.done();
  current = null;
  window.speechSynthesis?.cancel();
}

/** Plays Sarvam's audio, or the browser's own voice if there is none. Resolves when finished. */
export function playSpeech(base64: string | null, fallbackText: string, language = 'en-IN'): Promise<void> {
  stopSpeech();
  return new Promise((resolve) => {
    const limit = setTimeout(done, 25_000);
    function done() {
      clearTimeout(limit);
      resolve();
    }
    const browserVoice = () => {
      if (!window.speechSynthesis) return done();
      const u = new SpeechSynthesisUtterance(fallbackText);
      u.lang = language;
      u.onend = u.onerror = done;
      window.speechSynthesis.speak(u);
    };
    if (!base64) return browserVoice();
    const audio = new Audio(`data:audio/wav;base64,${base64}`);
    current = { audio, done };
    audio.onended = done;
    audio.onerror = browserVoice;
    audio.play().catch(browserVoice);
  });
}
