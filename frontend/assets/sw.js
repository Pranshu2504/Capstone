/*
 * ZORA service worker. Its only job is receiving things shared to ZORA from
 * other apps (see share_target in manifest.webmanifest). It caches no pages.
 */
const SHARE_CACHE = 'zora-share';
const MAX_PHOTOS = 6;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'POST' || url.pathname !== '/share-target') return;

  event.respondWith(
    (async () => {
      const next = new URL('/?shared=1', url.origin);
      try {
        const form = await event.request.formData();
        for (const key of ['title', 'text', 'url']) {
          const value = form.get(key);
          if (value) next.searchParams.set(key, String(value).slice(0, 2000));
        }
        const photos = form.getAll('photos').filter((f) => f && f.size).slice(0, MAX_PHOTOS);
        await caches.delete(SHARE_CACHE);
        const cache = await caches.open(SHARE_CACHE);
        await Promise.all(
          photos.map((file, i) => cache.put(`/__shared/${i}`, new Response(file, { headers: { 'Content-Type': file.type } }))),
        );
        if (photos.length) next.searchParams.set('photos', String(photos.length));
      } catch (err) {
        console.error('[share] could not read what was shared', err);
      }
      return Response.redirect(next.href, 303);
    })(),
  );
});
