/** Reading colours from a photo needs a canvas, which the Android build doesn't have. */
import type { Swatch } from './paletteMath';

export type { Swatch };
export const paletteSupported = false;

export async function paletteOf(_uri: string): Promise<Swatch[]> {
  return [];
}
