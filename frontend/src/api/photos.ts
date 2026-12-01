import { API_BASE_URL } from '@/config/api';
import type { ApiOutfit, ApiWardrobeItem } from './types';

/**
 * A garment photo the app can actually load, or null.
 * - Supabase signed URLs (and data URIs) are used as they are.
 * - Photos the server stored on its own disk come back as `/uploads/…` paths,
 *   which must be loaded from the API host, not the app's.
 * - Anything else (old bundled-asset names) is not a photo of the garment.
 */
export function resolvePhoto(image: string | null | undefined): string | null {
  if (!image) return null;
  if (/^(https?:|data:image\/)/i.test(image)) return image;
  if (image.startsWith('/uploads/')) return `${API_BASE_URL}${image}`;
  return null;
}

export const withPhoto = <T extends Pick<ApiWardrobeItem, 'image'>>(item: T): T => ({
  ...item,
  image: resolvePhoto(item.image),
});

export const outfitWithPhotos = (o: ApiOutfit): ApiOutfit => ({
  ...o,
  itemDetails: (o.itemDetails ?? []).map(withPhoto),
});
