/**
 * Garment photos are usually shot on white. On glass a white box looks like a
 * sticker, so the screen removes the backdrop: a flood fill from the photo's
 * edges clears near-white pixels that touch the border, with a soft edge. White
 * inside the garment (a white hoodie) is not connected to the border through
 * near-white pixels, so it stays. If the image can't be read (no CORS), or has
 * no white border, the original is used.
 */
import { useEffect, useState } from 'react';

const MAX_SIDE = 480;
const HARD = 246; // min(r,g,b) at or above this is backdrop
const SOFT = 232; // between SOFT and HARD: partly transparent edge
const cache = new Map<string, Promise<string>>();

function load(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image load failed'));
    img.src = src;
  });
}

async function cut(src: string): Promise<string> {
  const img = await load(src);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return src;
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h); // throws if the image is cross-origin without CORS
  const px = data.data;

  const light = (i: number) => Math.min(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (i: number) => {
    if (!seen[i] && light(i) >= SOFT) {
      seen[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  // Only worth it when the photo really has a light border.
  if (stack.length < (w + h) * 0.8) return src;

  let cleared = 0;
  while (stack.length) {
    const i = stack.pop()!;
    const l = light(i);
    px[i * 4 + 3] = l >= HARD ? 0 : Math.round(255 * ((HARD - l) / (HARD - SOFT)));
    cleared++;
    const x = i % w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < w * (h - 1)) push(i + w);
  }
  // Nearly everything cleared means the garment itself is near-white on white: keep the photo.
  if (cleared > w * h * 0.97) return src;
  ctx.putImageData(data, 0, 0);
  return canvas.toDataURL('image/png');
}

export function cutout(src: string): Promise<string> {
  let p = cache.get(src);
  if (!p) {
    p = cut(src).catch(() => src);
    cache.set(src, p);
  }
  return p;
}

/** The photo with its white backdrop removed; undefined for the moment it takes. */
export function useCutout(src: string | undefined): { src: string | undefined; cut: boolean } {
  const [out, setOut] = useState<{ from?: string; src?: string }>({});
  useEffect(() => {
    if (!src) return;
    let live = true;
    void cutout(src).then((r) => live && setOut({ from: src, src: r }));
    return () => {
      live = false;
    };
  }, [src]);
  const ready = out.from === src;
  // Waiting (rather than showing the original first) means each photo is downloaded once.
  return { src: ready ? out.src : undefined, cut: ready && out.src !== src };
}
