import fs from 'node:fs';
import sharp from 'sharp';
import { cleanBackground } from '../src/lib/background.js';
import { check, done } from './harness.js';

const W = 600, H = 800;
const shirt = (fill: string) => `<path d="M200 220 L260 190 Q300 220 340 190 L400 220 L470 320 L420 360 L390 320 L390 600 L210 600 L210 320 L180 360 L130 320 Z" fill="${fill}"/>`;
const make = (bg: string, body: string, noise = 6) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${bg}${body}</svg>`;
  return sharp(Buffer.from(svg)).removeAlpha().raw().toBuffer().then((raw) => {
    let seed = 7;
    for (let i = 0; i < raw.length; i++) {
      seed = (seed * 48271) % 2147483647;
      raw[i] = Math.max(0, Math.min(255, raw[i] + (seed % (noise * 2 + 1)) - noise));
    }
    return sharp(raw, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 88 }).toBuffer();
  });
};
const px = async (b: Buffer, fx: number, fy: number) => {
  const { data, info } = await sharp(b).raw().toBuffer({ resolveWithObject: true });
  const i = (Math.round(fy * (info.height - 1)) * info.width + Math.round(fx * (info.width - 1))) * info.channels;
  return [data[i], data[i + 1], data[i + 2]];
};
const white = (p: number[]) => p.every((v) => v > 248);

const wall = '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#cfc8bd"/><stop offset="1" stop-color="#b3aca2"/></linearGradient></defs><rect width="600" height="800" fill="url(#g)"/>';
const onWall = await cleanBackground(await make(wall, shirt('#a3242c')));
check('shaded wall removed', onWall && white(await px(onWall, 0.02, 0.02)) && white(await px(onWall, 0.98, 0.98)));
if (onWall) {
  const c = await px(onWall, 0.5, 0.5);
  check('garment colour kept', c[0] > 130 && c[1] < 70, c);
  const meta = await sharp(onWall).metadata();
  check('re-framed around the garment', meta.width! < 450 && meta.height! < 520, meta);
}
const onWhite = await cleanBackground(await make('<rect width="600" height="800" fill="#ffffff"/>', shirt('#1f2a44'), 2));
check('studio white handled', onWhite && white(await px(onWhite, 0.03, 0.5)));
check('white on white left alone', (await cleanBackground(await make('<rect width="600" height="800" fill="#fbfbfb"/>', shirt('#f6f6f4'), 2))) === null);
const busy = Array.from({ length: 160 }, (_, i) => `<rect x="${(i % 10) * 60}" y="${Math.floor(i / 10) * 50}" width="60" height="50" fill="hsl(${(i * 47) % 360} 60% ${30 + (i % 5) * 10}%)"/>`).join('');
check('busy background left alone', (await cleanBackground(await make(busy, shirt('#a3242c')))) === null);
check('plain picture with no garment left alone', (await cleanBackground(await make(wall, ''))) === null);
check('tiny image left alone', (await cleanBackground(await sharp({ create: { width: 20, height: 20, channels: 3, background: '#000' } }).png().toBuffer())) === null);
// Real photos with dim backgrounds, which an earlier version cut through: must be left alone.
for (const n of ['mood_powerful', 'mood_effortless', 'trend_1', 'outfit_hero', 'wardrobe_interior']) {
  check(`${n} left alone`, (await cleanBackground(fs.readFileSync(new URL(`../../frontend/assets/images/${n}.png`, import.meta.url)))) === null);
}
// A pale garment fading into a pale wall must not be cut into.
const fading = '<defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8d8478"/><stop offset="1" stop-color="#d6d1c8"/></linearGradient></defs>';
check('garment fading into the wall left alone', (await cleanBackground(await make('<rect width="600" height="800" fill="#d8d3ca"/>' + fading, shirt('url(#f)'), 3))) === null);
// A bed sheet with soft creases.
const sheet = '<rect width="600" height="800" fill="#e4e0d8"/>' + [120, 330, 540, 700].map((y) => `<path d="M0 ${y} Q300 ${y + 40} 600 ${y - 10}" stroke="#d8d3ca" stroke-width="14" fill="none"/>`).join('');
const onSheet = await cleanBackground(await make(sheet, shirt('#2f5d46'), 4));
check('creased light sheet removed', onSheet && white(await px(onSheet, 0.02, 0.5)));
if (process.env.SAMPLE_OUT) await sharp(await make(wall, shirt('#a3242c'))).toFile(`${process.env.SAMPLE_OUT}/before.jpg`).then(() => onWall && sharp(onWall).toFile(`${process.env.SAMPLE_OUT}/after.jpg`));
done('background');
