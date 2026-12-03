process.env.DATABASE_URL ??= process.env.TEST_DATABASE_URL ?? 'postgresql://zora@127.0.0.1:5544/zora';
import { createECDH, randomBytes } from 'node:crypto';
import { boot, call, check, done, garment, newGuest } from './harness.js';

const { isDue, isPushEndpoint, localNow, runReminders, pushKeys } = await import('../src/lib/reminders.js');
const { prisma } = await import('../src/lib/prisma.js');
const webpush = (await import('web-push')).default;

for (const ok of ['https://fcm.googleapis.com/fcm/send/abc', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/QH', 'https://wns2-sg2p.notify.windows.com/w/?token=1']) check('push service ' + ok.slice(8, 30), isPushEndpoint(ok));
for (const bad of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com.evil.com/x', 'https://evil.com/fcm.googleapis.com', 'https://fcm.googleapis.com:8443/x', 'https://user@fcm.googleapis.com/x', 'junk']) check('refused ' + bad, !isPushEndpoint(bad));
const at = new Date('2026-12-07T02:00:00Z'); // 07:30 in India
check('India time', localNow('Asia/Kolkata', at)?.minutes === 450 && localNow('Asia/Kolkata', at)?.date === '2026-12-07');
const r = { time: '07:30', timezone: 'Asia/Kolkata', lastSent: null as string | null };
check('due at the time', isDue(r, at) === '2026-12-07');
check('not before', isDue(r, new Date(at.getTime() - 60_000)) === null);
check('still due 59 minutes on', isDue(r, new Date(at.getTime() + 59 * 60_000)) !== null);
check('too late after an hour', isDue(r, new Date(at.getTime() + 61 * 60_000)) === null);
check('once a day', isDue({ ...r, lastSent: '2026-12-07' }, at) === null);
check('bad zone ignored', isDue({ ...r, timezone: 'Mars/Base' }, at) === null);

const server = await boot();
try {
  await prisma.reminder.deleteMany({});
  const g = newGuest();
  await call('POST', '/api/wardrobe', g, garment('Navy Shirt', 'Tops'));
  await call('POST', '/api/wardrobe', g, garment('Jeans', 'Bottoms'));
  const key = (await call('GET', '/api/reminders/key', {})).body.publicKey;
  check('server makes its own key', typeof key === 'string' && key.length > 80 && key === (await pushKeys()).publicKey);
  const ecdh = createECDH('prime256v1');
  const keys = { p256dh: ecdh.generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') };
  const endpoint = `https://fcm.googleapis.com/fcm/send/test-${Date.now()}`;
  const sub = { endpoint, keys };
  check('turn on', (await call('PUT', '/api/reminders', g, { subscription: sub, time: '07:30', timezone: 'Asia/Kolkata' })).status === 200);
  check('read back', (await call('POST', '/api/reminders/find', g, { endpoint })).body.time === '07:30');
  check('others cannot see it', (await call('POST', '/api/reminders/find', newGuest(), { endpoint })).body.time === null);
  check('internal address refused', (await call('PUT', '/api/reminders', g, { subscription: { endpoint: 'https://127.0.0.1/x', keys }, time: '07:30', timezone: 'Asia/Kolkata' })).status === 400);
  check('bad time refused', (await call('PUT', '/api/reminders', g, { subscription: sub, time: '25:00', timezone: 'Asia/Kolkata' })).status === 400);
  const got: string[] = [];
  check('sends today’s look when due', (await runReminders(at, async (_r, p) => void got.push(p))) === 1 && /Navy Shirt/.test(got[0] ?? ''), got);
  check('not twice', (await runReminders(new Date(at.getTime() + 120_000), async () => {})) === 0);
  const tomorrow = new Date(at.getTime() + 86_400_000);
  const both = await Promise.all([runReminders(tomorrow, async () => {}), runReminders(tomorrow, async () => {})]);
  check('overlapping runs send once', both[0] + both[1] === 1, both);
  // The real push library can encrypt for these keys.
  const k = await pushKeys();
  const req = webpush.generateRequestDetails(sub, '{"title":"x"}', { vapidDetails: { subject: 'mailto:a@b.invalid', publicKey: k.publicKey, privateKey: k.privateKey } });
  check('payload encrypts and signs', req.body!.length > 20 && /^vapid /.test(req.headers.Authorization as string));
  await runReminders(new Date(at.getTime() + 2 * 86_400_000), async () => { throw Object.assign(new Error('gone'), { statusCode: 410 }); });
  check('dead subscription removed', (await prisma.reminder.count({ where: { endpoint } })) === 0);
  await call('PUT', '/api/reminders', g, { subscription: sub, time: '07:30', timezone: 'Asia/Kolkata' });
  await call('DELETE', '/api/reminders', g, { endpoint });
  check('turn off', (await prisma.reminder.count({ where: { endpoint } })) === 0);
} finally {
  server.stop();
  await prisma.$disconnect();
}
done('reminders');
