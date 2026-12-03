export interface Shared {
  link: string;
  photos: number;
}

const KEY = 'zora.shared';
const CACHE = 'zora-share';

/** Captured at load, before navigation rewrites the address; survives a reload or sign-in redirect. */
function capture(): Shared | null {
  try {
    const q = new URLSearchParams(window.location.search);
    if (q.get('shared') === '1') {
      // Android apps usually put the link inside `text`, not `url`.
      const parts = [q.get('url'), q.get('text'), q.get('title')].filter(Boolean) as string[];
      const withLink = parts.find((p) => /https?:\/\//i.test(p));
      const link = withLink ? /https?:\/\/[^\s<>"']+/i.exec(withLink)![0] : parts[0] ?? '';
      const photos = Number(q.get('photos')) || 0;
      window.history.replaceState(null, '', '/');
      if (!link && !photos) return null;
      const shared = { link: photos ? '' : link, photos };
      window.sessionStorage.setItem(KEY, JSON.stringify(shared));
      return shared;
    }
    return JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
}

const initial = capture();
let pending = initial;

export const getShared = (): Shared | null => pending;

export const clearShared = (): void => {
  pending = null;
  window.sessionStorage.removeItem(KEY);
  void window.caches?.delete(CACHE);
};

export async function readSharedPhotos(): Promise<{ uri: string; name: string; type: string }[]> {
  if (!window.caches || !pending?.photos) return [];
  const cache = await window.caches.open(CACHE);
  const out: { uri: string; name: string; type: string }[] = [];
  for (let i = 0; i < pending.photos; i++) {
    const res = await cache.match(`/__shared/${i}`);
    if (!res) continue;
    const blob = await res.blob();
    out.push({ uri: URL.createObjectURL(blob), name: `shared-${i + 1}.${blob.type.split('/')[1] || 'jpg'}`, type: blob.type || 'image/jpeg' });
  }
  return out;
}
