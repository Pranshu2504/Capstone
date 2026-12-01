/**
 * Live try-on providers (iKawn, Decart) take one reference image at a time,
 * and each new one replaces the last. To dress someone in a shirt *and*
 * trousers together, the garment photos are stitched into a single outfit
 * image, head to toe, like a flat-lay.
 */
import type { Garment } from '@/mirror/protocol';

import { orderOutfit } from './prompts';
import { fetchImage } from './providers/types';

const WIDTH = 768;
const HEIGHT = 1024;
const PAD = 24;

/**
 * Returns the stitched image and the garments that made it in (those whose
 * photo could be loaded), or null when fewer than one photo loads.
 */
export async function composeOutfit(
  garments: Garment[],
): Promise<{ image: Blob; used: Garment[]; missing: Garment[] } | null> {
  const ordered = orderOutfit(garments);
  const loaded = await Promise.all(
    ordered.map(async (g) => {
      const blob = await fetchImage(g.imageUrl);
      if (!blob) return null;
      try {
        return { g, bitmap: await createImageBitmap(blob) };
      } catch {
        return null; // not a decodable image
      }
    }),
  );
  const ok = loaded.filter((x): x is { g: Garment; bitmap: ImageBitmap } => x !== null);
  const missing = ordered.filter((g) => !ok.some((x) => x.g === g));
  if (!ok.length) return null;

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  // Plain white background: what both providers recommend for references.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // One row per garment, stacked top to bottom (tops above bottoms).
  const rowH = (HEIGHT - PAD * (ok.length + 1)) / ok.length;
  ok.forEach(({ bitmap }, i) => {
    const boxW = WIDTH - PAD * 2;
    const scale = Math.min(boxW / bitmap.width, rowH / bitmap.height);
    const w = bitmap.width * scale;
    const h = bitmap.height * scale;
    const x = (WIDTH - w) / 2;
    const y = PAD + i * (rowH + PAD) + (rowH - h) / 2;
    ctx.drawImage(bitmap, x, y, w, h);
    bitmap.close();
  });

  const image = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
  return image ? { image, used: ok.map((x) => x.g), missing } : null;
}
