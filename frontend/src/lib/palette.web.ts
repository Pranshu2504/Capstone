/**
 * The main colours of the clothes in a photo, read on the device with a canvas.
 * Nothing is uploaded. Android has no canvas: see palette.ts.
 */
import { gather, type Swatch } from './paletteMath';

export type { Swatch };
export const paletteSupported = true;

const SIZE = 192;

export async function paletteOf(uri: string): Promise<Swatch[]> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new window.Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('unreadable photo'));
    el.src = uri;
  });
  const scale = SIZE / Math.max(image.naturalWidth, image.naturalHeight, 1);
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return [];
  context.drawImage(image, 0, 0, width, height);
  return gather(context.getImageData(0, 0, width, height).data, width, height);
}
