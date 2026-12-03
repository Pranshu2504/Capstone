/**
 * Cleans a plain background (wall, bed sheet, studio sweep) off a garment photo
 * and re-frames it on white. It grows outwards from the edges through pixels
 * that look like the surrounding background. When the result would be doubtful
 * (busy background, garment the same colour as it) the photo is left alone.
 */
import sharp from 'sharp';

const MAX_SIDE = 1400;
/** How far from the background colour still counts, and how big a step between neighbours. */
const NEAR = 34;
const DRIFT = 64;
const STEP = 11;

const dist = (px: Uint8Array | Buffer, i: number, c: number[]) =>
  Math.hypot(px[i * 3] - c[0], px[i * 3 + 1] - c[1], px[i * 3 + 2] - c[2]);

export async function cleanBackground(photo: Buffer): Promise<Buffer | null> {
  const { data, info } = await sharp(photo, { limitInputPixels: 40_000_000 })
    .rotate()
    .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels } = info;
  if (channels !== 3 || w < 40 || h < 40) return null;

  const edge: number[] = [];
  const rim = Math.max(1, Math.round(Math.min(w, h) * 0.015));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) if (x < rim || y < rim || x >= w - rim || y >= h - rim) edge.push(y * w + x);
  }
  const median = [0, 1, 2].map((c) => {
    const v = edge.map((i) => data[i * 3 + c]).sort((a, b) => a - b);
    return v[v.length >> 1];
  });
  // Only light backgrounds: in dark or dim photos shadows and dark cloth look alike.
  if (0.299 * median[0] + 0.587 * median[1] + 0.114 * median[2] < 140) return null;
  // Most of the frame must look like one background.
  if (edge.filter((i) => dist(data, i, median) < DRIFT).length / edge.length < 0.82) return null;

  const isBg = new Uint8Array(w * h);
  const stack: number[] = [];
  const claim = (i: number) => {
    isBg[i] = 1;
    stack.push(i);
  };
  for (const i of edge) if (!isBg[i] && dist(data, i, median) < NEAR) claim(i);
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    const from = [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]];
    for (const n of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
      if (n < 0 || n >= w * h || isBg[n]) continue;
      const far = dist(data, n, median);
      // Close to the background colour, or a gentle step along a shadow or gradient.
      if (far < NEAR || (far < DRIFT && dist(data, n, from) < STEP)) claim(n);
    }
  }

  // Keep the garment: the large connected pieces. Specks are background noise.
  const part = new Int32Array(w * h);
  const sizes = [0];
  for (let s = 0; s < w * h; s++) {
    if (isBg[s] || part[s]) continue;
    const id = sizes.length;
    let size = 0;
    part[s] = id;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop()!;
      size++;
      const x = i % w;
      for (const n of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (n >= 0 && n < w * h && !isBg[n] && !part[n]) {
          part[n] = id;
          stack.push(n);
        }
      }
    }
    sizes.push(size);
  }
  const largest = sizes.reduce((a, b) => Math.max(a, b), 0);
  const keep = (i: number) => part[i] > 0 && sizes[part[i]] >= largest * 0.04;

  let kept = 0;
  let x0 = w, y0 = h, x1 = 0, y1 = 0, onRim = 0;
  for (let i = 0; i < w * h; i++) {
    if (!keep(i)) continue;
    kept++;
    const x = i % w;
    const y = (i / w) | 0;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  for (const i of edge) if (keep(i)) onRim++;
  const share = kept / (w * h);
  // Almost nothing or almost everything left, or a "garment" that hugs the frame: not to be trusted.
  if (share < 0.06 || share > 0.9 || onRim / edge.length > 0.35) return null;
  // A garment fills a good part of its own outline; scattered fragments mean it blended in.
  if (kept / ((x1 - x0 + 1) * (y1 - y0 + 1)) < 0.32) return null;

  // A trustworthy cut runs along a visible outline. Where it passes between two
  // similar colours, it has probably gone through the garment.
  let outline = 0;
  let faint = 0;
  for (let y = 3; y < h - 3; y++) {
    for (let x = 3; x < w - 3; x++) {
      const i = y * w + x;
      if (!keep(i)) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (keep(i + dx + dy * w)) continue;
        const inner = i - 2 * dx - 2 * dy * w;
        const outer = i + 3 * dx + 3 * dy * w;
        outline++;
        if (dist(data, inner, [data[outer * 3], data[outer * 3 + 1], data[outer * 3 + 2]]) < 24) faint++;
      }
    }
  }
  if (!outline || faint / outline > 0.18) return null;

  const out = Buffer.from(data);
  for (let i = 0; i < w * h; i++) {
    if (keep(i)) continue;
    const x = i % w;
    // One-pixel soft edge where background meets garment.
    const touching = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w].some((n) => n >= 0 && n < w * h && keep(n));
    for (let c = 0; c < 3; c++) out[i * 3 + c] = touching ? (255 + data[i * 3 + c]) >> 1 : 255;
  }
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  const pad = Math.round(Math.max(bw, bh) * 0.06);
  return sharp(out, { raw: { width: w, height: h, channels: 3 } })
    .extract({ left: x0, top: y0, width: bw, height: bh })
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: '#ffffff' })
    .jpeg({ quality: 90 })
    .toBuffer();
}
