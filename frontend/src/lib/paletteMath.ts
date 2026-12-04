/** Turns a photo's pixels into a few named colours, leaving a plain backdrop out. */

export interface Swatch {
  hex: string;
  name: string;
  /** Fraction of the clothing pixels, 0–1. */
  share: number;
}

type RGB = [number, number, number];

const NAMES: [string, RGB][] = [
  ['Black', [20, 20, 22]], ['Charcoal', [60, 60, 66]], ['Grey', [130, 130, 132]], ['Silver', [190, 190, 192]], ['White', [244, 244, 242]],
  ['Ivory', [232, 222, 200]], ['Beige', [208, 188, 155]], ['Camel', [178, 134, 82]], ['Tan', [154, 98, 50]], ['Brown', [100, 62, 40]], ['Chocolate', [62, 40, 28]],
  ['Red', [196, 34, 40]], ['Maroon', [120, 30, 46]], ['Wine', [100, 28, 58]], ['Pink', [232, 140, 168]], ['Blush', [232, 196, 190]],
  ['Orange', [230, 120, 36]], ['Rust', [164, 82, 44]], ['Mustard', [200, 160, 50]], ['Yellow', [240, 214, 70]],
  ['Olive', [94, 98, 62]], ['Sage', [140, 156, 124]], ['Green', [50, 140, 70]], ['Emerald', [22, 96, 74]], ['Teal', [30, 120, 128]],
  ['Sky blue', [140, 188, 226]], ['Blue', [48, 100, 190]], ['Denim', [66, 94, 134]], ['Navy', [30, 42, 80]],
  ['Lavender', [176, 158, 214]], ['Purple', [112, 62, 150]],
];

/** Distance weighted roughly the way eyes are. */
const distance = (a: RGB, b: RGB) => Math.sqrt(2 * (a[0] - b[0]) ** 2 + 4 * (a[1] - b[1]) ** 2 + 3 * (a[2] - b[2]) ** 2) / 3;

const nameOf = (c: RGB) => NAMES.reduce((best, n) => (distance(c, n[1]) < distance(c, best[1]) ? n : best))[0];

const hexOf = (c: RGB) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();

/** The colour most of the photo's rim shares, if one clearly does. */
function backdrop(data: Uint8ClampedArray, width: number, height: number): RGB | null {
  const rim: RGB[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x > 1 && x < width - 2 && y > 1 && y < height - 2) continue;
      const i = (y * width + x) * 4;
      rim.push([data[i], data[i + 1], data[i + 2]]);
    }
  }
  const middle = (k: number) => rim.map((p) => p[k]).sort((a, b) => a - b)[rim.length >> 1];
  const colour: RGB = [middle(0), middle(1), middle(2)];
  return rim.filter((p) => distance(p, colour) < 28).length > rim.length * 0.6 ? colour : null;
}

export function gather(data: Uint8ClampedArray, width: number, height: number, most = 5): Swatch[] {
  const behind = backdrop(data, width, height);
  const differs = (c: RGB, x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const i = (y * width + x) * 4;
    return distance(c, [data[i], data[i + 1], data[i + 2]]) > 34;
  };
  const bins = new Map<number, { sum: RGB; n: number }>();
  const add = (skipBackdrop: boolean) => {
    bins.clear();
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        if (data[i + 3] < 128) continue;
        const c: RGB = [data[i], data[i + 1], data[i + 2]];
        if (skipBackdrop && behind && distance(c, behind) < 30) continue;
        // Where two colours meet, pixels are a blend of both that the outfit doesn't contain.
        if (skipBackdrop && (differs(c, x + 1, y) || differs(c, x - 1, y) || differs(c, x, y + 1) || differs(c, x, y - 1))) continue;
        const key = ((c[0] >> 5) << 6) | ((c[1] >> 5) << 3) | (c[2] >> 5);
        const bin = bins.get(key) ?? { sum: [0, 0, 0] as RGB, n: 0 };
        bin.sum = [bin.sum[0] + c[0], bin.sum[1] + c[1], bin.sum[2] + c[2]];
        bin.n += 1;
        bins.set(key, bin);
      }
    }
    return [...bins.values()].reduce((t, b) => t + b.n, 0);
  };
  let total = add(true);
  // A photo that is nearly all "backdrop" is a close-up of the cloth itself.
  if (total < width * height * 0.04) total = add(false);
  if (!total) return [];

  // Merge neighbouring shades, biggest first.
  const groups: { colour: RGB; n: number }[] = [];
  for (const bin of [...bins.values()].sort((a, b) => b.n - a.n)) {
    const colour: RGB = [bin.sum[0] / bin.n, bin.sum[1] / bin.n, bin.sum[2] / bin.n];
    const near = groups.find((g) => distance(g.colour, colour) < 40 || nameOf(g.colour) === nameOf(colour));
    if (near) near.n += bin.n;
    else groups.push({ colour, n: bin.n });
  }
  const sorted = groups.sort((a, b) => b.n - a.n);
  const strong = sorted.filter((g) => g.n / total >= 0.02);
  return (strong.length ? strong : sorted.slice(0, 1)).slice(0, most).map((g) => ({ hex: hexOf(g.colour), name: nameOf(g.colour), share: g.n / total }));
}
