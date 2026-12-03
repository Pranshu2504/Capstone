/**
 * "These were just added": the size prompt listens and asks for any sizes it
 * still needs. One place, so every way of adding clothes gets the same question.
 */
import type { ApiWardrobeItem } from '@/api/types';

type Listener = (items: ApiWardrobeItem[]) => void;
const listeners = new Set<Listener>();

export const askSizes = (items: ApiWardrobeItem[]) => listeners.forEach((l) => l(items));
export function onSizesWanted(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
