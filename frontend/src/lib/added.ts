/**
 * "These were just added": the review sheet listens. One place, so every way of
 * adding clothes (camera, gallery, link, share, voice) gets the same step.
 */
import type { ApiWardrobeItem } from '@/api/types';

type Listener = (items: ApiWardrobeItem[]) => void;
const listeners = new Set<Listener>();

export const announceAdded = (items: ApiWardrobeItem[]) => listeners.forEach((l) => l(items));
export function onAdded(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
