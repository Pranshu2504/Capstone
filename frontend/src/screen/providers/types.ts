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
  /** Set while the service has the session queued behind others; null otherwise. */
  onWaiting?: (reason: 'queue' | null) => void;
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
  /** Readies one garment photo before it is picked. Free. */
  preload?(url: string): Promise<void>;
  apply(camera: MediaStream, look: Look): Promise<void>;
  close(): void;
}

/** Longest side of a reference image sent to a provider. */
const REFERENCE_MAX = 1024;

/**
 * A garment photo straight off a phone can be several megabytes; the provider
 * uploads it before the first frame, over the screen's Wi-Fi. Re-encode it as
 * a JPEG no larger than 1024 px on a white ground (transparent cut-outs would
 * otherwise turn black). Small JPEGs pass through untouched.
 */
export async function prepareReference(blob: Blob): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return blob; // not decodable here; let the provider judge it
  }
  const scale = Math.min(1, REFERENCE_MAX / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && blob.type === 'image/jpeg' && blob.size < 400_000) {
    bitmap.close();
    return blob;
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    return blob;
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
  return out ?? blob;
}

/**
 * One name per photo. Signed storage links carry a new token every time they
 * are issued, but the file behind the same path is the same photo.
 */
export function photoKey(url: string): string {
  return url.includes('/storage/v1/object/sign/') ? url.split('?')[0] : url;
}

const PHOTOS_KEPT = 120;
const photos = new Map<string, Promise<Blob | null>>();

async function download(url: string): Promise<Blob | null> {
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return blob.size ? blob : null;
  } catch {
    return null;
  }
}

/** Image URL/data URI → Blob, or null if the browser may not read it (CORS). Downloaded once. */
export function fetchImage(url: string | undefined): Promise<Blob | null> {
  if (!url) return Promise.resolve(null);
  // A data URI is already in memory, and far too long to file things under.
  if (url.startsWith('data:')) return download(url);
  const key = photoKey(url);
  let photo = photos.get(key);
  if (photo) photos.delete(key);
  else {
    photo = download(url).then((blob) => {
      if (!blob) photos.delete(key); // try again next time
      return blob;
    });
  }
  photos.set(key, photo); // most recently used goes last
  if (photos.size > PHOTOS_KEPT) photos.delete(photos.keys().next().value!);
  return photo;
}
