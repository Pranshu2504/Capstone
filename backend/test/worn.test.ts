// A photo of someone wearing a piece is cut out to the garment; others are left alone.
import http from 'node:http';
import sharp from 'sharp';

import { boot, call, check, claude, done, newGuest } from './harness.js';

const picture = (background: string) => sharp({ create: { width: 200, height: 260, channels: 3, background } }).jpeg().toBuffer();
const cut = await picture('#ffffff');
const runs: any[] = [];
let fail = false;
const fashn = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    res.writeHead(200, { 'content-type': 'application/json' });
    if (req.url?.startsWith('/v1/run')) {
      runs.push(JSON.parse(raw));
      return res.end(JSON.stringify({ id: 'p1', error: null }));
    }
    res.end(JSON.stringify(fail ? { id: 'p1', status: 'failed', output: null, error: { name: 'PipelineError', message: 'no' } } : { id: 'p1', status: 'completed', output: [`data:image/jpeg;base64,${cut.toString('base64')}`], error: null }));
  });
});
await new Promise<void>((r) => fashn.listen(4603, '127.0.0.1', r));

const server = await boot({ FASHN_API_KEY: 'fa-test', FASHN_BASE_URL: 'http://127.0.0.1:4603/v1', TRYON_POLL_INTERVAL_MS: '50' });
const reading = (worn: boolean) => () => ({ name: 'red t-shirt', category: 'Tops', color: '#C62B33', colorName: 'Red', fabric: 'Cotton', pattern: 'solid', occasions: ['casual'], styleTags: [], seasons: [], formality: 2, description: 'A red t-shirt.', worn, sizeLabel: '', brand: '' });
const upload = async (who: Record<string, string>) => {
  const form = new FormData();
  form.append('photos', new Blob([new Uint8Array(await picture('#3558b8'))], { type: 'image/jpeg' }), 'a.jpg');
  return call('POST', '/api/wardrobe/upload', who, form);
};
try {
  const g = newGuest();
  claude.reply = reading(false);
  let r = await upload(g);
  check('a garment on its own is not sent to FASHN', r.status === 201 && runs.length === 0 && r.body[0].cleaned === false, [r.body, runs.length]);

  claude.reply = reading(true);
  r = await upload(g);
  check('a worn one is cut out, original kept', r.status === 201 && runs.length === 1 && r.body[0].cleaned === true, [r.body, runs.length]);
  check('cheapest edit, naming the garment', runs[0].model_name === 'edit' && runs[0].inputs.generation_mode === 'fast' && /Red red t-shirt/.test(runs[0].inputs.prompt), runs[0].inputs?.prompt);
  const back = await call('POST', `/api/wardrobe/${r.body[0].id}/background`, g, { clean: false });
  check('the original can be brought back', back.status === 200 && back.body.cleaned === false, back.body);

  fail = true;
  r = await upload(g);
  check('if FASHN fails the photo is still added', r.status === 201 && r.body[0].cleaned === false && r.body[0].name === 'red t-shirt', r.body);

  // The button: a worn piece that was added as uploaded.
  fail = false;
  claude.reply = reading(true);
  let n = runs.length;
  const kept = r.body[0].id;
  r = await call('POST', `/api/wardrobe/${kept}/background`, g, { clean: true });
  check('"remove background" cuts a worn piece out', r.status === 200 && r.body.cleaned === true && runs.length === n + 1, [r.body, runs.length]);
  await call('POST', `/api/wardrobe/${kept}/background`, g, { clean: false });
  // A flat photo on a busy background, which free cleaning can't manage.
  claude.reply = reading(false);
  const noise = await sharp(Buffer.from(Array.from({ length: 200 * 260 * 3 }, (_, i) => (i * 7919) % 251)), { raw: { width: 200, height: 260, channels: 3 } }).jpeg().toBuffer();
  const form = new FormData();
  form.append('photos', new Blob([new Uint8Array(noise)], { type: 'image/jpeg' }), 'b.jpg');
  const busy = (await call('POST', '/api/wardrobe/upload', g, form)).body[0];
  n = runs.length;
  r = await call('POST', `/api/wardrobe/${busy.id}/background`, g, { clean: true });
  check('a busy background is removed too', r.status === 200 && r.body.cleaned === true && runs.length === n + 1, [busy.cleaned, r.body, runs.length]);
  await call('POST', `/api/wardrobe/${busy.id}/background`, g, { clean: false });
  fail = true;
  claude.reply = reading(true);
  r = await call('POST', `/api/wardrobe/${busy.id}/background`, g, { clean: true });
  check('a failure says to try again', r.status === 502 && /Try again/.test(r.body.error), r.body);
  fail = false;

  const other = newGuest();
  const before = runs.length;
  for (let k = 0; k < 7; k++) r = await upload(other);
  check('guests have a daily cap on cut-outs', runs.length === before + 6 && r.status === 201 && r.body[0].cleaned === false, [before, runs.length]);
} finally {
  server.stop();
  fashn.close();
}
done('worn');
