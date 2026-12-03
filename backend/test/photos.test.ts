import sharp from 'sharp';
import { BASE, boot, call, check, claude, done, newGuest } from './harness.js';

claude.reply = () => ({ name: 'red tee', category: 'Tops', color: '#a3242c', colorName: 'Red', fabric: 'Cotton', pattern: 'solid', occasions: ['casual'], styleTags: [], seasons: [], formality: 2, description: 'd', sizeLabel: '', brand: '' });
const shirt = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#d9d4cb"/><path d="M200 220 L400 220 L470 320 L420 360 L390 320 L390 600 L210 600 L210 320 L180 360 L130 320 Z" fill="#a3242c"/></svg>')).jpeg().toBuffer();
const dark = await sharp({ create: { width: 400, height: 500, channels: 3, background: '#181410' } }).jpeg().toBuffer();
const upload = (who: Record<string, string>, buf: Buffer) => {
  const form = new FormData();
  form.append('photos', new Blob([new Uint8Array(buf)], { type: 'image/jpeg' }), 'p.jpg');
  return call('POST', '/api/wardrobe/upload', who, form);
};
const corner = async (path: string) => {
  const b = Buffer.from(await (await fetch(`${BASE}${path}`)).arrayBuffer());
  return [...(await sharp(b).raw().toBuffer())].slice(0, 3);
};

const server = await boot();
try {
  const a = newGuest();
  const one = (await upload(a, shirt)).body[0];
  check('plain background cleaned on upload', one.cleaned === true && (await corner(one.image)).every((v) => v > 248), one);
  const back = (await call('POST', `/api/wardrobe/${one.id}/background`, a, { clean: false })).body;
  check('original comes back', back.cleaned === false && (await corner(back.image))[2] < 230, back);
  check('cleaned file removed', (await fetch(`${BASE}${one.image}`)).status === 404);
  const again = (await call('POST', `/api/wardrobe/${one.id}/background`, a, { clean: true })).body;
  check('can clean again', again.cleaned === true, again);
  const two = (await upload(a, dark)).body[0];
  check('dark photo left as is', two.cleaned === false, two);
  const no = await call('POST', `/api/wardrobe/${two.id}/background`, a, { clean: true });
  check('explains when it cannot', no.status === 422 && /plain/.test(no.body.error), no);
  check('others cannot toggle', (await call('POST', `/api/wardrobe/${one.id}/background`, newGuest(), { clean: false })).status === 404);
  await call('DELETE', `/api/wardrobe/${one.id}`, a);
  check('delete removes both photos', (await fetch(`${BASE}${again.image}`)).status === 404 && (await fetch(`${BASE}${back.image}`)).status === 404);
  await call('DELETE', `/api/wardrobe/${two.id}`, a);
} finally {
  server.stop();
}
done('photos');
