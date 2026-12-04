/**
 * Someone photographed the garment while wearing it: ask FASHN's `edit` model
 * for the garment alone on white, as the wardrobe photo. This redraws the
 * piece, so the original is always kept for the person to switch back to.
 * One FASHN credit per photo (fast mode, 1k).
 * https://docs.fashn.ai/api-reference/edit
 */
import sharp from 'sharp';

import { isTryOnConfigured } from '../tryon/config/env.js';
import { fashnService } from '../tryon/services/fashn.service.js';

const MAX_SIDE = 1536;

export const canExtract = isTryOnConfigured;

export function extractPrompt(garment: { name: string; colorName: string; category: string }): string {
  return (
    `Remove the person completely. Show only the ${garment.colorName} ${garment.name} (${garment.category.toLowerCase()}) from this photo, ` +
    'as a flat product photo: front view, whole item, centred on a plain white background. ' +
    'Keep its exact colour, fabric, pattern, print, logos, lettering, neckline, sleeves and length. ' +
    'No body, skin, hair, mannequin, hanger, other clothing, accessories or added text.'
  );
}

/** The garment on its own as a JPEG, or null if that couldn't be done. */
export async function extractGarment(
  photo: Buffer,
  garment: { name: string; colorName: string; category: string },
  timeoutMs = 45_000,
): Promise<Buffer | null> {
  if (!canExtract) return null;
  try {
    const input = await sharp(photo, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 92 })
      .toBuffer();
    const id = await fashnService.run('edit', {
      image: `data:image/jpeg;base64,${input.toString('base64')}`,
      prompt: extractPrompt(garment),
      resolution: '1k',
      generation_mode: 'fast',
      output_format: 'jpeg',
      return_base64: true,
    });
    const done = await fashnService.waitForCompletion(id, { timeoutMs });
    const out = done.output?.[0];
    if (!out) return null;
    const bytes = out.startsWith('data:')
      ? Buffer.from(out.slice(out.indexOf(',') + 1), 'base64')
      : Buffer.from(await (await fetch(out, { signal: AbortSignal.timeout(20_000) })).arrayBuffer());
    // Decoding proves it is a picture before it replaces anything.
    return await sharp(bytes).jpeg({ quality: 90 }).toBuffer();
  } catch (err) {
    console.warn('[extract] kept the original photo:', err instanceof Error ? err.message : err);
    return null;
  }
}
