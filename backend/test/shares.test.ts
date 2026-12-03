import { BASE, boot, call, check, done, garment, newGuest } from './harness.js';

const server = await boot({ CORS_ORIGIN: 'https://app.invalid' });
const post = (path: string, fields: Record<string, string>) =>
  fetch(`${BASE}${path}`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: BASE }, body: new URLSearchParams(fields) });
try {
  const g = newGuest();
  const shirt = (await call('POST', '/api/wardrobe', g, garment('<script>alert(1)</script> Shirt', 'Tops'))).body;
  const jeans = (await call('POST', '/api/wardrobe', g, garment('Jeans', 'Bottoms'))).body;
  const made = await call('POST', '/api/shares', g, { itemIds: [shirt.id, jeans.id], question: 'Dinner "tonight" <b>?' });
  check('share created', made.status === 201 && /^\/look\/[A-Za-z0-9_-]{20,}$/.test(made.body.path), made.body);
  check("cannot share someone else's clothes", (await call('POST', '/api/shares', newGuest(), { itemIds: [shirt.id] })).status === 400);
  const view = await fetch(`${BASE}${made.body.path}`);
  const html = await view.text();
  check('friend sees it without signing in', view.status === 200 && /Jeans/.test(html) && /<form method="post"/.test(html));
  check('names and question are escaped', !/<script>alert/.test(html) && !/<b>\?/.test(html) && /&lt;script&gt;/.test(html));
  check('no scripts allowed, not indexed', /default-src 'none'/.test(view.headers.get('content-security-policy') ?? '') && /noindex/.test(view.headers.get('x-robots-tag') ?? ''));
  const sent = await post(made.body.path, { name: 'Priya <i>', verdict: 'love', comment: 'Add the watch' });
  check('opinion sent from the page itself', sent.status === 303, sent.status);
  check('thank you shown', /Thank you/.test(await (await fetch(`${BASE}${sent.headers.get('location')}`)).text()));
  check('name required', (await post(made.body.path, { name: ' ', verdict: 'love' })).status === 400);
  check('bad verdict refused', (await post(made.body.path, { name: 'x', verdict: 'meh' })).status === 400);
  const mine = (await call('GET', '/api/shares', g)).body;
  check('owner reads replies', mine.length === 1 && mine[0].opinions[0].comment === 'Add the watch' && mine[0].items.length === 2, mine);
  check('others see none of it', (await call('GET', '/api/shares', newGuest())).body.length === 0);
  check('others cannot delete', (await call('DELETE', `/api/shares/${mine[0].id}`, newGuest())).status === 404);
  let last = 0;
  for (let i = 0; i < 22; i++) last = (await post(made.body.path, { name: `n${i}`, verdict: 'no' })).status;
  check('floods are stopped', last === 429, last);
  check('owner deletes', (await call('DELETE', `/api/shares/${mine[0].id}`, g)).status === 204);
  check('link then dead', (await fetch(`${BASE}${made.body.path}`)).status === 404);
  check('app routes keep their origin rule', (await fetch(`${BASE}/api/wardrobe`, { headers: { ...g, Origin: 'https://evil.invalid' } })).status === 403);
} finally {
  server.stop();
}
done('shares');
