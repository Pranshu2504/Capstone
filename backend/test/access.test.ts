import { take } from '../src/lib/limits.js';
import { boot, call, check, done, garment, newGuest } from './harness.js';

// Limits, as pure counting.
const g = { id: 'u1', guest: true, ip: '1.1.1.1' };
for (let i = 0; i < 5; i++) check('guest try-on allowed', take('tryon', g) === null);
check('guest try-on capped', /limit/.test(take('tryon', g) ?? ''));
check('address cap covers fresh guests', (() => { let n = 0; while (take('tryon', { id: `x${n}`, guest: true, ip: '1.1.1.1' }) === null) n++; return n === 15; })());
check('other address unaffected', take('tryon', { id: 'y', guest: true, ip: '2.2.2.2' }) === null);
check('refusal takes nothing', take('tryon', { id: 'z', guest: true, ip: '3.3.3.3' }, 6) !== null && take('tryon', { id: 'z', guest: true, ip: '3.3.3.3' }, 5) === null);
check('new day resets', take('tryon', g, 1, new Date(Date.now() + 86_400_000)) === null);

const server = await boot();
try {
  const a = newGuest();
  const b = newGuest();
  check('no identity gets nothing', (await call('GET', '/api/wardrobe', {})).status === 401);
  check('short key refused', (await call('GET', '/api/wardrobe', { 'X-Guest-Key': 'short' })).status === 401);
  const first = await Promise.all([call('GET', '/api/wardrobe', a), call('GET', '/api/user/me', a), call('GET', '/api/outfits', a)]);
  check('parallel first requests make one closet', first.every((r) => r.status === 200), first.map((r) => r.status));
  const item = (await call('POST', '/api/wardrobe', a, garment('A shirt', 'Tops'))).body;
  check('guest sees own piece', (await call('GET', '/api/wardrobe', a)).body.length === 1);
  check('other guest sees nothing', (await call('GET', '/api/wardrobe', b)).body.length === 0);
  check('other guest cannot open it', (await call('GET', `/api/wardrobe/${item.id}`, b)).status === 404);
  check('other guest cannot edit it', (await call('PATCH', `/api/wardrobe/${item.id}`, b, { name: 'mine' })).status === 404);
  check('other guest cannot delete it', (await call('DELETE', `/api/wardrobe/${item.id}`, b)).status === 404);
  check('profiles are separate', (await call('PATCH', '/api/user/me', a, { topSize: 'XL' })).status === 200 && (await call('GET', '/api/user/me', b)).body.topSize === null);
  check('guest cannot save a face', (await call('GET', '/api/user/face', a)).status === 401);
  check('try-on list is gone', (await call('GET', '/api/tryon', a)).status !== 200);

  // Signing up keeps the guest's closet.
  const id = Date.now().toString(36);
  const token = { Authorization: `Bearer tok-${id}` };
  const synced = await call('POST', '/api/auth/sync', { ...token, ...a }, {});
  check('sign-up claims the guest closet', synced.status === 201 && (await call('GET', '/api/wardrobe', token)).body.length === 1, synced.body);
  check('claimed key no longer opens the account', (await call('GET', '/api/wardrobe', a)).body.length === 0);
  const other = { Authorization: `Bearer tok-b${id}` };
  await call('POST', '/api/auth/sync', other, {});
  check('another account starts empty', (await call('GET', '/api/wardrobe', other)).body.length === 0);

  // A guest who spends the AI allowance keeps getting looks from the built-in engine.
  const c = newGuest();
  await call('POST', '/api/wardrobe', c, garment('A shirt', 'Tops'));
  await call('POST', '/api/wardrobe', c, garment('Jeans', 'Bottoms'));
  let status = '';
  for (let i = 0; i < 61; i++) status = (await call('POST', '/api/recommend/ask', c, { message: 'office' })).body.aiStatus;
  check('AI allowance spent: engine carries on', status === 'daily limit reached', status);
} finally {
  server.stop();
}
done('access');
