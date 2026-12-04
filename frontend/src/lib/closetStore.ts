/**
 * What the Closet remembers on this device for each account: favourites, passes,
 * categories the person made, and whether the swipe instructions have been seen.
 * (The server has no fields for these yet.) Also whether the Closet menu is open,
 * which the bottom bar and the screen share.
 */
import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { useAuth } from '@/context/AuthContext';

export interface ClosetMemory {
  favourites: string[];
  passed: string[];
  categories: string[];
  swipeHelpSeen: boolean;
}

const EMPTY: ClosetMemory = { favourites: [], passed: [], categories: [], swipeHelpSeen: false };

const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const emit = () => listeners.forEach((l) => l());

const memory = new Map<string, ClosetMemory>();
const loading = new Set<string>();
const keyFor = (owner: string) => `@zora_closet_${owner}`;

function load(owner: string) {
  if (memory.has(owner) || loading.has(owner)) return;
  loading.add(owner);
  void AsyncStorage.getItem(keyFor(owner))
    .catch(() => null)
    .then((saved) => {
      let parsed: Partial<ClosetMemory> = {};
      try {
        parsed = saved ? JSON.parse(saved) : {};
      } catch {
        // A damaged entry is only preferences: start again.
      }
      memory.set(owner, { ...EMPTY, ...parsed });
      loading.delete(owner);
      emit();
    });
}

function change(owner: string, edit: (m: ClosetMemory) => Partial<ClosetMemory>) {
  const before = memory.get(owner) ?? EMPTY;
  const after = { ...before, ...edit(before) };
  memory.set(owner, after);
  emit();
  void AsyncStorage.setItem(keyFor(owner), JSON.stringify(after)).catch(() => {});
}

const without = (list: string[], id: string) => list.filter((x) => x !== id);

export function useClosetMemory() {
  const owner = useAuth().session?.user.id ?? 'guest';
  useEffect(() => load(owner), [owner]);
  const state = useSyncExternalStore(subscribe, () => memory.get(owner) ?? EMPTY, () => EMPTY);
  return {
    ...state,
    ready: memory.has(owner),
    favourite: (id: string) => change(owner, (m) => ({ favourites: [...without(m.favourites, id), id], passed: without(m.passed, id) })),
    pass: (id: string) => change(owner, (m) => ({ passed: [...without(m.passed, id), id], favourites: without(m.favourites, id) })),
    unfavourite: (id: string) => change(owner, (m) => ({ favourites: without(m.favourites, id) })),
    addCategory: (name: string) => change(owner, (m) => ({ categories: [...m.categories, name] })),
    dismissSwipeHelp: () => change(owner, () => ({ swipeHelpSeen: true })),
  };
}

let menuOpen = false;
export function setClosetMenu(open: boolean) {
  if (open === menuOpen) return;
  menuOpen = open;
  emit();
}
export const useClosetMenu = () => useSyncExternalStore(subscribe, () => menuOpen, () => false);
