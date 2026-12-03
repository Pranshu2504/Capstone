/**
 * Cuts a microphone stream into spoken phrases and packs each as 16 kHz mono
 * WAV for speech to text. Pure functions, so they can be tested.
 */
export const TARGET_RATE = 16_000;
const PREROLL_MS = 400;
const END_SILENCE_MS = 900;
const MIN_VOICE_MS = 250;
const MAX_PHRASE_MS = 12_000;
const MIN_LEVEL = 0.012;

const rms = (frame: Float32Array) => {
  let sum = 0;
  for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
  return Math.sqrt(sum / (frame.length || 1));
};

export class Segmenter {
  private noise = 0.004;
  private before: Float32Array[] = [];
  private phrase: Float32Array[] | null = null;
  private voicedMs = 0;
  private quietMs = 0;
  private totalMs = 0;
  private loudRun = 0;

  constructor(private rate: number, private onPhrase: (samples: Float32Array) => void, private onStart: () => void = () => {}) {}

  reset(): void {
    this.before = [];
    this.phrase = null;
    this.loudRun = 0;
  }

  push(input: Float32Array): void {
    const frame = new Float32Array(input);
    const ms = (frame.length / this.rate) * 1000;
    const level = rms(frame);
    const loud = level > Math.max(MIN_LEVEL, this.noise * 3);

    if (!this.phrase) {
      // The room's own noise sets the bar; speech is what stands well above it.
      if (!loud) this.noise = this.noise * 0.95 + level * 0.05;
      else this.noise = this.noise * 0.998 + level * 0.002;
      this.before.push(frame);
      while (this.before.length > 1 && ((this.before.length - 1) * frame.length * 1000) / this.rate > PREROLL_MS) this.before.shift();
      this.loudRun = loud ? this.loudRun + 1 : 0;
      if (this.loudRun >= 2) {
        this.phrase = [...this.before];
        this.before = [];
        this.voicedMs = ms * 2;
        this.quietMs = 0;
        this.totalMs = ms * this.phrase.length;
        this.onStart();
      }
      return;
    }

    this.phrase.push(frame);
    this.totalMs += ms;
    if (loud) {
      this.voicedMs += ms;
      this.quietMs = 0;
    } else this.quietMs += ms;

    if (this.quietMs >= END_SILENCE_MS || this.totalMs >= MAX_PHRASE_MS) {
      const parts = this.phrase;
      const enough = this.voicedMs >= MIN_VOICE_MS;
      // A phrase that never pauses is probably steady noise: learn it as background.
      if (this.totalMs >= MAX_PHRASE_MS) this.noise = Math.max(this.noise, level * 0.6);
      this.reset();
      if (!enough) return;
      const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) {
        out.set(p, at);
        at += p.length;
      }
      this.onPhrase(out);
    }
  }
}

export function downsample(samples: Float32Array, from: number, to = TARGET_RATE): Float32Array {
  if (from <= to) return samples;
  const ratio = from / to;
  const out = new Float32Array(Math.floor(samples.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * ratio);
    const b = Math.min(samples.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = a; j < b; j++) sum += samples[j];
    out[i] = sum / Math.max(1, b - a);
  }
  return out;
}

export function encodeWav(samples: Float32Array, rate = TARGET_RATE): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i));
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true));
  return buffer;
}
