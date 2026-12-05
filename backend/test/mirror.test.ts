/** Linking a paired mirror to an account, and taking the account off it again. */
import { randomBytes } from 'node:crypto';

import { WebSocket } from 'ws';

import { parseRss, rainAhead } from '../src/routes/mirrorData.js';
import { BASE, boot, call, check, done, garment, newGuest } from './harness.js';

const WS = `${BASE.replace('http', 'ws')}/ws/mirror`;

// ── Pure helpers ────────────────────────────────────────────────────────────

const rss = `<rss><channel><title>Top stories</title>
<item><title>Monsoon reaches Kerala early - The Hindu</title><source url="https://thehindu.com">The Hindu</source><pubDate>Sat, 05 Dec 2026 08:12:00 GMT</pubDate></item>
<item><title><![CDATA[Markets close higher &amp; rupee steadies]]></title><pubDate>not a date</pubDate></item>
</channel></rss>`;
const heads = parseRss(rss);
check('RSS headlines lose the " - Source" suffix', heads[0]?.title === 'Monsoon reaches Kerala early' && heads[0].source === 'The Hindu', heads);
check('RSS dates become ISO, bad ones null', heads[0]?.publishedAt === '2026-12-05T08:12:00.000Z' && heads[1]?.publishedAt === null, heads);
check('CDATA and entities are decoded', heads[1]?.title === 'Markets close higher & rupee steadies', heads);

const hourly = {
  time: ['2026-12-05T13:00', '2026-12-05T14:00', '2026-12-05T15:00', '2026-12-05T16:00'],
  precipitation_probability: [90, 10, 55, 70],
};
const rain = rainAhead('2026-12-05T14:30', hourly);
check('rain ahead ignores hours already past', rain?.chance === 70 && rain.from === '15:00', rain);
check('no rain reminder below 40%', rainAhead('2026-12-05T14:00', { time: hourly.time, precipitation_probability: [0, 10, 20, 39] }) === null);

/** Opens a socket, says hello and returns the first message of the wanted type. */
function hello(message: object, want: string) {
  return new Promise<{ ws: WebSocket; msg: any }>((resolve, reject) => {
    const ws = new WebSocket(WS);
    const timer = setTimeout(() => reject(new Error(`no ${want}`)), 5000);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', ...message })));
    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type !== want) return;
      clearTimeout(timer);
      resolve({ ws, msg });
    });
  });
}

// A fake key and a closed port: a session that passes the checks fails to reach
// the provider (502) instead of spending anything.
const server = await boot({ IKAWN_API_KEY: 'ik_test_not_real', IKAWN_API_BASE: 'http://127.0.0.1:9' });
try {
  const clock = await call('GET', '/api/mirror/time', {});
  check('the server tells a mirror the time', clock.status === 200 && Math.abs(clock.body.now - Date.now()) < 5000, clock.body);

  const key = randomBytes(32).toString('hex');
  const screen = await hello({ role: 'screen', key, epoch: 0 }, 'welcome');
  const phone = await hello({ role: 'controller', code: screen.msg.code }, 'paired');
  const pairing = { screenId: phone.msg.screenId, token: phone.msg.token };
  const account = { Authorization: `Bearer tok-mirror${randomBytes(4).toString('hex')}` };
  const onScreen = () => call('GET', '/api/mirror/screen-data', { 'X-Screen-Key': key, 'X-Screen-Epoch': '0' });

  await call('POST', '/api/auth/sync', account, {});
  await call('POST', '/api/wardrobe', account, garment('Mirror Shirt', 'Tops'));
  const linked = await call('POST', '/api/mirror/link', account, pairing);
  check('an account links to the paired screen', linked.status === 200, linked);
  const shown = await onScreen();
  check('the screen shows that wardrobe', shown.body?.linked && shown.body.wardrobe.some((w: any) => w.name === 'Mirror Shirt'), shown.body);
  check('the screen knows its owner is signed in', shown.body?.user?.signedIn === true, shown.body?.user);

  // Paid live sessions: only for a screen paired with a signed-in account.
  const session = (screenKey: string, epoch = 0) =>
    call('POST', '/api/mirror/ikawn-session', {}, { screenKey, epoch, capability: 'tryon', idempotencyKey: randomBytes(8).toString('hex') });
  check('a signed-in pairing may start a session', (await session(key)).status === 502);
  const log = await call('GET', '/api/mirror/log', {});
  check('the attempt is in the try-on log', log.body.lines.some((l: string) => /session asked \(tryon\)/.test(l)) && log.body.lines.some((l: string) => /could not reach iKawn/.test(l)), log.body);
  const say = (screenKey: string, line: string) => call('POST', '/api/mirror/log', {}, { screenKey, line });
  await say(key, 'token eyJhbGciOiJIUzI1NiJ9abcdefghijklmnop.payload.sig done');
  const lastLine = (await call('GET', '/api/mirror/log', {})).body.lines.at(-1);
  check('screens can add lines, tokens blanked', /token \[…\] done/.test(lastLine), lastLine);
  check('only a connected screen can', (await say(randomBytes(32).toString('hex'), 'x')).status === 403);
  check('a stale pairing may not', (await session(key, 7)).status === 403);
  const strayKey = randomBytes(32).toString('hex');
  const stray = await hello({ role: 'screen', key: strayKey, epoch: 0 }, 'welcome');
  check('an unpaired screen may not', (await session(strayKey)).status === 403);
  const guestPhone = await hello({ role: 'controller', code: stray.msg.code }, 'paired');
  await call('POST', '/api/mirror/link', newGuest(), { screenId: guestPhone.msg.screenId, token: guestPhone.msg.token });
  const refused = await session(strayKey);
  check('a screen paired with a guest may not', refused.status === 403 && /sign in/i.test(refused.body.error), refused.body);
  check('nor fetch a fallback token', (await call('POST', '/api/mirror/decart-token', {}, { screenKey: strayKey })).status !== 200);
  stray.ws.close();
  guestPhone.ws.close();

  // A write from the phone reaches the screen as a refresh, and laundry shows as a reminder.
  const refreshed = new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), 5000);
    screen.ws.on('message', (raw) => {
      if (JSON.parse(String(raw)).type === 'refresh') {
        clearTimeout(timer);
        resolve(true);
      }
    });
  });
  const shirt = shown.body.wardrobe.find((w: any) => w.name === 'Mirror Shirt');
  const washed = await call('PATCH', `/api/wardrobe/${shirt.id}`, account, { status: 'laundry' });
  check('a piece goes in the laundry', washed.status === 200, washed);
  check('the screen is told to reload', await refreshed);
  const after = await onScreen();
  check('the screen lists it as in the laundry', after.body?.unavailable?.laundry?.includes('Mirror Shirt'), after.body);

  const forged = await call('POST', '/api/mirror/unlink', {}, { ...pairing, token: '0.not-a-real-token' });
  check('a forged token cannot unlink', forged.status === 401, forged);
  check('and the screen stays linked', (await onScreen()).body?.linked === true);

  const unlinked = await call('POST', '/api/mirror/unlink', {}, pairing);
  check('the paired phone can unlink after sign-out', unlinked.status === 200, unlinked);
  check('the screen no longer shows the wardrobe', (await onScreen()).body?.linked === false);

  phone.ws.close();
  screen.ws.close();

  // ── A screen that drops for a moment ──────────────────────────────────────
  const blipKey = randomBytes(32).toString('hex');
  const first = await hello({ role: 'screen', key: blipKey, epoch: 0 }, 'welcome');
  const remote = await hello({ role: 'controller', code: first.msg.code }, 'paired');
  const seen: any[] = [];
  remote.ws.on('message', (raw) => seen.push(JSON.parse(String(raw))));
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const wasOffline = () => seen.some((m) => m.type === 'screen' && m.online === false);

  first.ws.close();
  await pause(300);
  remote.ws.send(JSON.stringify({ type: 'command', reqId: 'held-1', command: { action: 'tryon.clear' } }));
  await pause(300);
  check('a brief drop is not announced', !wasOffline(), seen);
  check('a command sent meanwhile is not refused', !seen.some((m) => m.type === 'reply'), seen);
  const delivered = hello({ role: 'screen', key: blipKey, epoch: 0 }, 'command');
  const back = await delivered;
  check('the held command reaches the returning screen', back.msg.reqId === 'held-1', back.msg);

  back.ws.close();
  await pause(300);
  remote.ws.send(JSON.stringify({ type: 'command', reqId: 'held-2', command: { action: 'tryon.clear' } }));
  await pause(8500);
  check('a screen that stays away is announced', wasOffline(), seen);
  check('and what it was asked is answered', seen.some((m) => m.type === 'reply' && m.reqId === 'held-2' && m.ok === false), seen);
  remote.ws.close();
} finally {
  server.stop();
}
done('mirror link');
