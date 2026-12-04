/**
 * Whether a <video> is showing a real picture yet.
 *
 * Live try-on SDKs hand over their output stream as soon as the WebRTC track
 * is subscribed, before a frame is decoded, and the model's first frames are
 * black while it warms up. Switching the mirror to that stream at once is
 * the black screen people saw. Instead the screen keeps the plain camera up
 * and only crossfades once this says the output has a real, moving picture.
 *
 * It also drops back to the camera if the output goes black or freezes for
 * a while mid-session (a garment swap, a stalled connection), so the person
 * never stares at a dead frame.
 */
import { useEffect, useState } from 'react';

const SIZE = 16;
/** Mean luma (0–255) below which a frame counts as black. */
const DARK = 14;
/** And the spread between the darkest and brightest sample under which it is flat. */
const FLAT = 18;
/** Consecutive good samples before the picture counts as live. */
const GOOD_TO_SHOW = 2;
/** Black or frozen for this long after being live: back to the camera. */
const LOST_AFTER_MS = 1500;

export type Frame = 'none' | 'black' | 'picture';

/** Reads a downscaled copy of the current frame. Exported for tests. */
export function classify(pixels: Uint8ClampedArray): Frame {
  if (!pixels.length) return 'none';
  let sum = 0;
  let min = 255;
  let max = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const y = 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
    sum += y;
    if (y < min) min = y;
    if (y > max) max = y;
  }
  const mean = sum / (pixels.length / 4);
  return mean < DARK && max - min < FLAT ? 'black' : 'picture';
}

export function useLivePicture(video: HTMLVideoElement | null, stream: MediaStream | null): boolean {
  const [live, setLive] = useState(false);

  useEffect(() => {
    setLive(false);
    if (!video || !stream) return;

    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      // Can't look: fall back to the old behaviour once frames have a size.
      const onData = () => setLive(true);
      video.addEventListener('loadeddata', onData, { once: true });
      return () => video.removeEventListener('loadeddata', onData);
    }

    let good = 0;
    let shown = false;
    let lastTime = -1;
    let lastChange = performance.now();
    let badSince: number | null = null;

    const sample = () => {
      if (video.readyState < 2 || !video.videoWidth) return;
      const now = performance.now();
      if (video.currentTime !== lastTime) {
        lastTime = video.currentTime;
        lastChange = now;
      }
      const frozen = now - lastChange > LOST_AFTER_MS;
      let frame: Frame = 'none';
      try {
        ctx.drawImage(video, 0, 0, SIZE, SIZE);
        frame = classify(ctx.getImageData(0, 0, SIZE, SIZE).data);
      } catch {
        frame = 'picture'; // unreadable (should not happen for WebRTC): trust that it plays
      }
      const ok = frame === 'picture' && !frozen;

      if (!shown) {
        good = ok ? good + 1 : 0;
        if (good >= GOOD_TO_SHOW) {
          shown = true;
          badSince = null;
          setLive(true);
        }
        return;
      }
      if (ok) {
        badSince = null;
      } else {
        badSince ??= now;
        if (now - badSince > LOST_AFTER_MS) {
          shown = false;
          good = 0;
          setLive(false);
        }
      }
    };

    // 10 checks a second of a 16×16 copy: the switch feels immediate and costs next to nothing.
    const timer = setInterval(sample, 100);
    return () => clearInterval(timer);
  }, [video, stream]);

  return live;
}
