import type { TryOnProvider } from '@/mirror/protocol';

import type { Look } from '../prompts';

export type LiveState = 'connecting' | 'connected' | 'generating' | 'reconnecting' | 'disconnected';

export interface ProviderCallbacks {
  onState: (state: LiveState) => void;
  /** The dressed video, or null when there is none to show. */
  onOutput: (stream: MediaStream | null) => void;
  /** Billed seconds so far in this session. */
  onTick: (seconds: number) => void;
  onNotice: (kind: 'error' | 'info', text: string) => void;
}

/**
 * One live try-on backend. The engine owns the camera and hands it in; a
 * provider opens its session on the first apply() and reuses it afterwards.
 */
export interface LiveProvider {
  readonly name: TryOnProvider;
  readonly isOpen: boolean;
  /** Camera capture the provider works best with; the engine opens the camera to suit the first provider. */
  readonly camera?: { width: number; height: number; frameRate: number };
  /** Warm-up that costs nothing (load SDK code). Safe to call repeatedly. */
  prepare(): Promise<void>;
  apply(camera: MediaStream, look: Look): Promise<void>;
  close(): void;
}

/** Image URL/data URI → Blob, or null if the browser may not read it (CORS). */
export async function fetchImage(url: string | undefined): Promise<Blob | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return blob.size ? blob : null;
  } catch {
    return null;
  }
}
