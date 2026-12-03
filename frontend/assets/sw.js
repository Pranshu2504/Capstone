/*
 * ZORA service worker. It receives things shared to ZORA and shows reminders. Shares arrive from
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

// Morning outfit notifications.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    /* show the default */
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'ZORA', {
      body: data.body || 'Your look for today is ready.',
      icon: '/images/icon-192.png',
      badge: '/images/icon-192.png',
      tag: 'zora-today',
      data: { url: '/?from=reminder' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const app = open.find((c) => new URL(c.url).pathname === '/');
      if (app) return app.focus();
      return self.clients.openWindow('/');
    })(),
  );
});
