/**
 * Colour understanding for the recommender.
 *
 * Garments carry a hex swatch (from the vision pass) and a colour name. This
 * turns them into hue/saturation/lightness, a colour family, and a harmony
 * score between two pieces — the rules a stylist applies without thinking:
 * neutrals go with anything, tonal and analogous pairs are calm, a
 * complementary pair is a deliberate statement, and two loud unrelated
 * colours fight.
 */

export interface Hsl {
  h: number; // 0–360
  s: number; // 0–1
  l: number; // 0–1
}

export type ColorFamily =
  | 'black'
  | 'white'
  | 'grey'
  | 'beige'
  | 'brown'
  | 'navy'
  | 'denim'
  | 'red'
  | 'orange'
  | 'yellow'
  | 'olive'
  | 'green'
  | 'teal'
  | 'blue'
  | 'purple'
  | 'pink'
  | 'maroon'
  | 'gold';

export function hexToHsl(hex: string): Hsl | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex?.trim() ?? '');
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  return { h, s, l };
}

/** Name hints win over the swatch: "navy" photographed in shade still reads as navy. */
const NAME_FAMILIES: [RegExp, ColorFamily][] = [
  [/\b(black|onyx|jet|ebony|charcoal black)\b/i, 'black'],
  [/\b(white|ivory|off[- ]?white|cream|pearl|ecru|chalk)\b/i, 'white'],
  [/\b(grey|gray|charcoal|slate|ash|silver|graphite|greige)\b/i, 'grey'],
  [/\b(beige|sand|camel|khaki|tan|taupe|stone|nude|oat|biscuit)\b/i, 'beige'],
  [/\b(brown|walnut|chocolate|coffee|mocha|rust|cognac|chestnut|umber)\b/i, 'brown'],
  [/\b(navy|midnight|ink)\b/i, 'navy'],
  [/\b(denim|indigo|chambray)\b/i, 'denim'],
  [/\b(maroon|burgundy|wine|oxblood|plum)\b/i, 'maroon'],
  [/\b(red|scarlet|crimson|cherry|ruby)\b/i, 'red'],
  [/\b(orange|coral|peach|apricot|terracotta|saffron)\b/i, 'orange'],
  [/\b(gold|golden|mustard|ochre)\b/i, 'gold'],
  [/\b(yellow|lemon|butter)\b/i, 'yellow'],
  [/\b(olive|army|moss|sage)\b/i, 'olive'],
  [/\b(green|emerald|mint|forest|bottle)\b/i, 'green'],
  [/\b(teal|turquoise|aqua|petrol)\b/i, 'teal'],
  [/\b(blue|cobalt|sky|azure|royal|powder)\b/i, 'blue'],
  [/\b(purple|violet|lavender|lilac|mauve)\b/i, 'purple'],
  [/\b(pink|blush|rose|fuchsia|magenta|salmon)\b/i, 'pink'],
];

export function colorFamily(hex: string, name = ''): ColorFamily {
  for (const [re, fam] of NAME_FAMILIES) if (re.test(name)) return fam;
  const c = hexToHsl(hex);
  if (!c) return 'grey';
  if (c.l < 0.14) return 'black';
  if (c.l > 0.9 && c.s < 0.4) return 'white';
  if (c.s < 0.12) return 'grey';
  // Low-saturation warm tones are the beige/brown neutrals.
  if (c.h >= 20 && c.h < 50 && c.s < 0.45) return c.l > 0.55 ? 'beige' : 'brown';
  if (c.h >= 200 && c.h < 250 && c.l < 0.3) return 'navy';
  if (c.h < 12 || c.h >= 345) return c.l < 0.32 ? 'maroon' : 'red';
  if (c.h < 40) return c.l < 0.35 ? 'brown' : 'orange';
  if (c.h < 52) return 'gold';
  if (c.h < 68) return 'yellow';
  if (c.h < 95) return 'olive';
  if (c.h < 160) return 'green';
  if (c.h < 195) return 'teal';
  if (c.h < 255) return 'blue';
  if (c.h < 290) return 'purple';
  return 'pink';
}

const NEUTRALS = new Set<ColorFamily>(['black', 'white', 'grey', 'beige', 'navy', 'denim', 'brown']);
export const isNeutral = (f: ColorFamily) => NEUTRALS.has(f);

/** Families that read as "festive" in an Indian context: rich, warm, jewel and metallic. */
const FESTIVE = new Set<ColorFamily>(['red', 'maroon', 'gold', 'yellow', 'orange', 'pink', 'green', 'teal', 'purple']);
export const isFestiveColor = (f: ColorFamily) => FESTIVE.has(f);

/** Warm undertones suit earthy and warm hues; cool undertones suit jewel tones, blues and greys. */
const WARM_FLATTERING = new Set<ColorFamily>(['beige', 'brown', 'olive', 'orange', 'gold', 'yellow', 'red', 'green', 'white']);
const COOL_FLATTERING = new Set<ColorFamily>(['navy', 'blue', 'teal', 'purple', 'pink', 'grey', 'maroon', 'black', 'white', 'green']);

export function undertoneFit(family: ColorFamily, undertone?: string | null): number {
  if (!undertone || undertone === 'neutral') return 0;
  if (undertone === 'warm') return WARM_FLATTERING.has(family) ? 1 : COOL_FLATTERING.has(family) ? -0.5 : 0;
  if (undertone === 'cool') return COOL_FLATTERING.has(family) ? 1 : WARM_FLATTERING.has(family) ? -0.5 : 0;
  return 0;
}

const hueGap = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/**
 * How well two garments' colours sit together, from -1 (clash) to 1 (great).
 * Symmetric. Neutrals pair with everything; between two chromatic colours
 * the hue relationship decides.
 */
export function pairHarmony(a: { hex: string; family: ColorFamily }, b: { hex: string; family: ColorFamily }): number {
  const na = isNeutral(a.family);
  const nb = isNeutral(b.family);
  const ca = hexToHsl(a.hex);
  const cb = hexToHsl(b.hex);

  if (na && nb) {
    // Two neutrals always work; a little light/dark contrast is better than none.
    if (ca && cb && Math.abs(ca.l - cb.l) < 0.08 && a.family !== b.family) return 0.4;
    return 0.8;
  }
  if (na || nb) return 0.9;
  if (!ca || !cb) return 0.3;

  const gap = hueGap(ca.h, cb.h);
  const bothLoud = ca.s > 0.55 && cb.s > 0.55 && ca.l > 0.3 && cb.l > 0.3;
  if (gap < 18) return 0.75; // tonal / monochrome
  if (gap < 45) return 0.6; // analogous
  if (gap > 150) return bothLoud ? 0.2 : 0.65; // complementary: a statement unless both shout
  return bothLoud ? -0.8 : -0.1; // unrelated hues
}

/** Lightness contrast between top and bottom: a little separation looks intentional. */
export function contrast(aHex: string, bHex: string): number {
  const a = hexToHsl(aHex);
  const b = hexToHsl(bHex);
  if (!a || !b) return 0.5;
  return Math.abs(a.l - b.l);
}
