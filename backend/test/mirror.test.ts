/** Linking a paired mirror to an account, and taking the account off it again. */
import { randomBytes } from 'node:crypto';

import { WebSocket } from 'ws';

import { BASE, boot, call, check, done, garment } from './harness.js';

const WS = `${BASE.replace('http', 'ws')}/ws/mirror`;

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

const server = await boot();
try {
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

  const forged = await call('POST', '/api/mirror/unlink', {}, { ...pairing, token: '0.not-a-real-token' });
  check('a forged token cannot unlink', forged.status === 401, forged);
  check('and the screen stays linked', (await onScreen()).body?.linked === true);

  const unlinked = await call('POST', '/api/mirror/unlink', {}, pairing);
  check('the paired phone can unlink after sign-out', unlinked.status === 200, unlinked);
  check('the screen no longer shows the wardrobe', (await onScreen()).body?.linked === false);

  phone.ws.close();
  screen.ws.close();
} finally {
  server.stop();
}
done('mirror link');
