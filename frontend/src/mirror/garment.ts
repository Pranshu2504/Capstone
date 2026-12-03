import type { ApiWardrobeItem } from '@/api/types';
import type { Garment } from './protocol';

/**
 * The garment photo to send. Absolute URLs (Supabase) go as is; /uploads/…
 * paths (photos stored on our own backend) go as paths, and the screen
 * resolves them against its own API base. Anything else (bundled demo assets)
 * is not a real photo of the garment, so it is left out.
 */
export function garmentPhoto(item: ApiWardrobeItem): string | undefined {
  const img = item.image;
  if (!img) return undefined;
  if (/^(https?:|data:image\/)/i.test(img) || /^\/uploads\//.test(img)) return img;
  return undefined;
}

/** A wardrobe piece as the mirror screen understands it. */
export function garmentFromItem(item: ApiWardrobeItem): Garment {
  return {
    id: item.id,
    name: item.name,
    category: item.category,
    colorName: item.colorName,
    fabric: item.fabric,
    imageUrl: garmentPhoto(item),
  };
}
