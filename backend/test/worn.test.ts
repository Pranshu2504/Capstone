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

  fail = false;
  await upload(g);
  const before = runs.length;
  r = await upload(g);
  check('guests have a daily cap on cut-outs', before === 3 && runs.length === 3 && r.status === 201, [before, runs.length]);
} finally {
  server.stop();
  fashn.close();
}
done('worn');
