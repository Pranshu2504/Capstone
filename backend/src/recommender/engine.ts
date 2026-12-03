/**
 * The deterministic core of the recommender.
 *
 *   1. Taste model   — what this person likes, learned from their verdicts
 *                      (liked / rejected looks) and what they actually wear.
 *   2. Item scoring  — every garment against the context (occasion, formality,
 *                      weather, festival) and the profile (undertone, palette,
 *                      style words, fit, the "never suggest" list).
 *   3. Assembly      — complete outfits from slots (top+bottom or one-piece,
 *                      plus outerwear/shoes when needed), scored for colour
 *                      harmony, formality coherence and pattern balance.
 *   4. Ranking       — best-first with diversity (MMR), so three suggestions
 *                      are three different ideas, not one look three times.
 *
 * Every score keeps its reasons, so the app can say *why*, and Claude (when
 * configured) re-ranks and words the shortlist without being able to invent
 * clothes.
 */
import type { User, WardrobeItem } from '@prisma/client';

import {
  colorFamily,
  contrast,
  isFestiveColor,
  isNeutral,
  pairHarmony,
  undertoneFit,
  type ColorFamily,
} from './color.js';
import type { RecContext } from './context.js';

export type Slot = 'top' | 'bottom' | 'onepiece' | 'outer' | 'shoes' | 'accessory';

export interface HistoryOutfit {
  itemIds: string[];
  liked: boolean | null;
  date: Date;
}

/** Extra steer from the "what should I wear" questions. All optional. */
export interface Prefs {
  mood?: string[];
  colorTheme?: string;
  repeatPolicy?: 'any' | 'avoid' | 'dustoff' | string;
  notes?: string;
}

export interface ItemFeatures {
  item: WardrobeItem;
  slot: Slot;
  family: ColorFamily;
  ethnic: boolean;
  patterned: boolean;
}

export interface ScoredItem extends ItemFeatures {
  score: number;
  reasons: string[];
  blocked: boolean;
}

export interface Candidate {
  id: string;
  items: ScoredItem[];
  score: number;
  breakdown: { items: number; harmony: number; coherence: number; context: number; history: number };
  reasons: string[];
}

export interface Taste {
  family: Map<ColorFamily, number>;
  item: Map<string, number>;
  rejectedSets: string[][];
  likedCount: number;
  rejectedCount: number;
  wornFormality: number | null;
}

// ── Features ────────────────────────────────────────────────────────────────

const ETHNIC_RE = /\b(kurta|kurti|saree|sari|lehenga|sherwani|salwar|anarkali|dupatta|churidar|nehru|bandhgala|ethnic|dhoti|pathani|phulkari|chikankari|jutti|mojari|kolhapuri)\b/i;

export function slotOf(item: WardrobeItem): Slot {
  const c = item.category.toLowerCase();
  if (c.startsWith('top')) return 'top';
  if (c.startsWith('bottom')) return 'bottom';
  if (c.startsWith('dress')) return 'onepiece';
  if (c.startsWith('outer')) return 'outer';
  if (c.startsWith('shoe')) return 'shoes';
  return 'accessory';
}

export function features(item: WardrobeItem): ItemFeatures {
  const text = [item.name, item.description ?? '', ...item.styleTags].join(' ');
  return {
    item,
    slot: slotOf(item),
    family: colorFamily(item.color, item.colorName),
    ethnic: item.occasions.includes('indian') || ETHNIC_RE.test(text),
    patterned: Boolean(item.pattern && !/solid|plain|none/i.test(item.pattern)),
  };
}

// ── 1. Taste model ──────────────────────────────────────────────────────────

const DAY = 86_400_000;

/**
 * Learns preferences from behaviour. Explicit verdicts weigh most; wearing a
 * piece is a softer, implicit "yes". Older signals decay (half-life ~60 days)
 * so the model follows taste as it changes.
 */
export function learnTaste(items: WardrobeItem[], history: HistoryOutfit[]): Taste {
  const byId = new Map(items.map((i) => [i.id, i]));
  // Sum and count per key, then damped: one verdict nudges, repeated ones convince.
  const acc = <K>() => new Map<K, { sum: number; n: number }>();
  const family = acc<ColorFamily>();
  const item = acc<string>();
  const bump = <K>(m: Map<K, { sum: number; n: number }>, k: K, v: number) => {
    const cur = m.get(k) ?? { sum: 0, n: 0 };
    m.set(k, { sum: cur.sum + v, n: cur.n + 1 });
  };

  for (const o of history) {
    if (o.liked === null) continue;
    const age = Math.max(0, (Date.now() - o.date.getTime()) / DAY);
    // Rejections count a little more than likes: a "no" is the clearest signal there is.
    const w = Math.pow(0.5, age / 60) * (o.liked ? 1 : -1.3);
    for (const id of o.itemIds) {
      bump(item, id, w);
      const it = byId.get(id);
      // A verdict is mostly about the combination; colours inherit only a little of it.
      if (it) bump(family, colorFamily(it.color, it.colorName), w * 0.35);
    }
  }

  // Implicit: what gets worn. Normalised so one heavily-worn piece cannot swamp everything.
  const maxWorn = Math.max(1, ...items.map((i) => i.timesWorn));
  for (const it of items) {
    if (!it.timesWorn) continue;
    const w = (it.timesWorn / maxWorn) * 0.6;
    bump(item, it.id, w * 0.5);
    bump(family, colorFamily(it.color, it.colorName), w * 0.25);
  }

  const damp = <K>(m: Map<K, { sum: number; n: number }>) =>
    new Map([...m].map(([k, { sum, n }]) => [k, Math.max(-1, Math.min(1, (sum * 2) / (n + 2)))]));

  const worn = items.filter((i) => i.timesWorn > 0 && i.formality != null);
  const wornFormality = worn.length
    ? worn.reduce((a, i) => a + i.formality! * i.timesWorn, 0) / worn.reduce((a, i) => a + i.timesWorn, 0)
    : null;

  return {
    family: damp(family),
    item: damp(item),
    rejectedSets: history.filter((o) => o.liked === false).map((o) => o.itemIds),
    likedCount: history.filter((o) => o.liked === true).length,
    rejectedCount: history.filter((o) => o.liked === false).length,
    wornFormality,
  };
}

// ── 2. Item scoring ─────────────────────────────────────────────────────────

const OCCASION_ALIASES: Record<string, string[]> = {
  campus: ['casual', 'campus'],
  formal: ['formal', 'office', 'events'],
  office: ['office', 'formal'],
  indian: ['indian', 'events'],
  events: ['events', 'date', 'indian'],
  date: ['date', 'events'],
};

const COLOR_THEME_FAMILIES: Record<string, ColorFamily[]> = {
  neutral: ['beige', 'white', 'grey', 'brown'],
  monochrome: ['black', 'grey', 'white'],
  earthy: ['brown', 'olive', 'beige', 'orange'],
  bold: ['red', 'orange', 'yellow', 'pink', 'purple', 'teal', 'green'],
  soft: ['white', 'beige', 'pink', 'blue', 'purple'],
  jewel: ['navy', 'green', 'maroon', 'teal', 'purple'],
};

const MOOD_TAGS: Record<string, RegExp> = {
  powerful: /structured|tailored|sharp|bold|statement|power/i,
  effortless: /relaxed|minimal|easy|linen|soft|casual/i,
  playful: /print|colour|color|quirky|fun|graphic|pattern/i,
  mysterious: /dark|black|moody|sleek|monochrome/i,
  warm: /knit|earthy|cosy|cozy|wool|soft/i,
  sharp: /tailored|crisp|structured|clean|minimal/i,
};

const words = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2);

export function scoreItem(
  f: ItemFeatures,
  ctx: RecContext,
  user: User,
  taste: Taste,
  prefs: Prefs = {},
): ScoredItem {
  const { item } = f;
  let s = 0;
  const reasons: string[] = [];
  const text = [item.name, item.description ?? '', item.pattern ?? '', ...item.styleTags, item.fabric].join(' ').toLowerCase();

  // Hard filter: the "never suggest" list from their profile.
  const blocked = (user.avoid ?? []).some((a) => {
    const w = words(a);
    return w.length > 0 && w.every((x) => text.includes(x.replace(/s$/, '')));
  });
  if (blocked) return { ...f, score: -99, reasons: ['on your "never suggest" list'], blocked: true };

  // Occasion.
  const wanted = OCCASION_ALIASES[ctx.occasion] ?? [ctx.occasion];
  if (ctx.occasion === 'indian') {
    if (f.ethnic) { s += 2.4; reasons.push('ethnic wear for the occasion'); }
    else if (f.slot === 'top' || f.slot === 'onepiece') s -= 0.8;
  } else if (item.occasions.some((o) => wanted.includes(o))) { s += 1.6; reasons.push(`made for ${ctx.occasion}`); }
  else if (item.occasions.length) s -= 0.5;
  // Festive ethnic pieces (silk palazzos, juttis, anarkalis) are for festive
  // days, not an ordinary office Thursday — unless a festival is close.
  const festiveSoon = ctx.festivals.some((x) => x.ethnic && x.daysAway <= 2);
  if (f.ethnic && (item.formality ?? 3) >= 4 && ctx.occasion !== 'indian' && ctx.occasion !== 'events' && !festiveSoon) s -= 1.4;

  // Formality.
  if (item.formality != null) {
    const gap = Math.abs(item.formality - ctx.formality);
    s -= gap * 0.55;
    if (gap <= 0.5) reasons.push('right level of dressy');
  }

  // Weather and season.
  const t = ctx.tempC ?? 25;
  const warmFabric = /wool|cashmere|fleece|tweed|velvet|corduroy|leather|knit/i.test(item.fabric + ' ' + item.name);
  const coolFabric = /linen|cotton|chambray|seersucker|khadi|rayon|chiffon/i.test(item.fabric);
  if (t <= 16) {
    if (warmFabric || item.seasons.includes('winter')) { s += 0.9; reasons.push(`warm enough for ${Math.round(t)}°`); }
    if (/linen|shorts|sleeveless|tank/i.test(text)) s -= 1.2;
  } else if (t >= 30) {
    if (coolFabric || item.seasons.includes('summer')) { s += 0.9; reasons.push(`breathable at ${Math.round(t)}°`); }
    // Heat outranks taste: a favourite wool sweater is still wrong at 39°.
    if (warmFabric || item.seasons.includes('winter')) s -= t >= 34 ? 4 : 2.5;
    if (f.slot === 'outer') s -= 2.5;
  } else if (t >= 26 && (warmFabric || item.seasons.includes('winter'))) s -= 1;
  if (ctx.season === 'monsoon' && /suede|silk|white/i.test(text)) s -= 0.4;

  // Festivals: lean into the day's colours; ethnic pieces get a lift in the run-up.
  const fest = ctx.festivals.find((x) => x.daysAway <= 2);
  if (fest) {
    if (fest.colors.includes(f.family)) { s += 0.7; reasons.push(`${f.family} suits ${fest.name}`); }
    if (fest.ethnic && f.ethnic) s += 0.6;
    if (fest.name === 'Diwali' && f.family === 'black' && f.slot !== 'shoes') s -= 0.5;
  } else if (ctx.weddingSeason && ctx.occasion === 'indian' && isFestiveColor(f.family)) s += 0.3;

  // Profile.
  const ut = undertoneFit(f.family, user.skinUndertone);
  if (ut > 0) { s += 0.45; reasons.push(`${f.family} flatters a ${user.skinUndertone} undertone`); }
  else if (ut < 0) s -= 0.25;
  const paletteFamilies = new Set(user.palette.map((p) => colorFamily(p)));
  if (paletteFamilies.has(f.family)) { s += 0.35; reasons.push('in your palette'); }
  if (user.fitPreference && text.includes(user.fitPreference)) { s += 0.3; reasons.push(`${user.fitPreference} fit, as you like`); }
  const moods = [...(prefs.mood ?? []), ...user.moodKeywords.map((m) => m.toLowerCase())];
  if (moods.some((m) => MOOD_TAGS[m]?.test(text))) { s += 0.35; reasons.push('matches your style words'); }
  if (prefs.colorTheme && COLOR_THEME_FAMILIES[prefs.colorTheme]) {
    s += COLOR_THEME_FAMILIES[prefs.colorTheme].includes(f.family) ? 0.8 : -0.3;
  }

  // Learned taste.
  const ia = taste.item.get(item.id) ?? 0;
  const fa = taste.family.get(f.family) ?? 0;
  s += ia * 1.2 + fa * 0.6;
  if (ia > 0.35) reasons.push('a piece you keep coming back to');
  if (ia < -0.35) reasons.push('you passed on this recently');

  // Rotation: avoid yesterday's clothes, surface forgotten ones.
  const days = item.lastWorn ? (Date.now() - item.lastWorn.getTime()) / DAY : null;
  const avoidRepeat = prefs.repeatPolicy !== 'any';
  if (days !== null && days < 3 && avoidRepeat) s -= 1.6;
  else if (days !== null && days < 7 && avoidRepeat) s -= 0.6;
  if (prefs.repeatPolicy === 'dustoff') {
    if (!item.timesWorn || item.dustOff) { s += 1.1; reasons.push('hardly worn — time it came out'); }
    else s -= Math.min(1, item.timesWorn / 10);
  } else if (!item.timesWorn) s += 0.15;

  return { ...f, score: s, reasons, blocked: false };
}

// ── 3. Outfit assembly ──────────────────────────────────────────────────────

function harmony(items: ScoredItem[]): number {
  const main = items.filter((i) => i.slot !== 'accessory');
  if (main.length < 2) return 0.6;
  let total = 0;
  let n = 0;
  for (let i = 0; i < main.length; i++) {
    for (let j = i + 1; j < main.length; j++) {
      // Shoes matter less to the overall palette than garment-to-garment pairs.
      const w = main[i].slot === 'shoes' || main[j].slot === 'shoes' ? 0.5 : 1;
      total += w * pairHarmony({ hex: main[i].item.color, family: main[i].family }, { hex: main[j].item.color, family: main[j].family });
      n += w;
    }
  }
  let h = total / n;
  // More than two loud colours reads busy, whatever the pairwise maths says.
  const loud = new Set(main.filter((i) => !isNeutral(i.family)).map((i) => i.family));
  if (loud.size > 2) h -= 0.4 * (loud.size - 2);
  return h;
}

function coherence(items: ScoredItem[]): number {
  let c = 0;
  const f = items.map((i) => i.item.formality).filter((x): x is number => x != null);
  if (f.length > 1) c -= (Math.max(...f) - Math.min(...f)) * 0.35;
  if (items.filter((i) => i.patterned).length > 1) c -= 0.6;
  const top = items.find((i) => i.slot === 'top');
  const bottom = items.find((i) => i.slot === 'bottom');
  if (top && bottom && contrast(top.item.color, bottom.item.color) < 0.06 && top.family !== bottom.family) c -= 0.3;
  // Style register: ethnic shoes under a western outfit (or trainers under a
  // kurta set) clash even when the colours agree. Kurta + jeans fusion is fine.
  const garments = items.filter((i) => i.slot === 'top' || i.slot === 'bottom' || i.slot === 'onepiece');
  const ethnicShare = garments.length ? garments.filter((i) => i.ethnic).length / garments.length : 0;
  const shoes = items.find((i) => i.slot === 'shoes');
  if (shoes?.ethnic && ethnicShare === 0) c -= 0.9;
  if (shoes && !shoes.ethnic && ethnicShare === 1 && /sneaker|trainer|running/i.test(shoes.item.name)) c -= 0.6;
  return c;
}

const overlap = (a: string[], b: string[]) => a.filter((x) => b.includes(x)).length;

function contextFit(items: ScoredItem[], ctx: RecContext): { score: number; reason?: string } {
  const fest = ctx.festivals.find((x) => x.daysAway <= 2);
  if (fest?.ethnic && items.some((i) => i.ethnic) && items.some((i) => fest.colors.includes(i.family)))
    return { score: 0.8, reason: `festive and in ${fest.name} colours` };
  if (ctx.occasion === 'indian' && !items.some((i) => i.ethnic)) return { score: -1.2 };
  const t = ctx.tempC ?? 25;
  if (t <= 16 && !items.some((i) => i.slot === 'outer') && !items.some((i) => /wool|knit|fleece/i.test(i.item.fabric)))
    return { score: -0.6 };
  return { score: 0 };
}

/**
 * Builds complete outfits. Each slot keeps only its best few pieces so the
 * combinations stay small (≈6×6 pairs) while still exploring real choices.
 */
export function assemble(scored: ScoredItem[], ctx: RecContext, taste: Taste): Candidate[] {
  const pool = (slot: Slot, n: number) =>
    scored.filter((s) => s.slot === slot && !s.blocked).sort((a, b) => b.score - a.score).slice(0, n);
  const tops = pool('top', 7);
  const bottoms = pool('bottom', 7);
  const ones = pool('onepiece', 5);
  const outers = pool('outer', 4);
  const shoes = pool('shoes', 4);

  const t = ctx.tempC ?? 25;
  // Outerwear is about temperature first. A blazer-style layer can lift a
  // dressy western look on a mild day, but never goes over festive ethnic wear.
  const wantOuter = t <= 20 || (ctx.formality >= 4 && ctx.occasion !== 'indian' && t <= 26);

  const bases: ScoredItem[][] = [];
  for (const top of tops) for (const bottom of bottoms) bases.push([top, bottom]);
  for (const one of ones) bases.push([one]);
  // A wardrobe of only tops (or only bottoms) still deserves a suggestion.
  if (!bases.length) for (const x of [...tops, ...bottoms]) bases.push([x]);

  const out: Candidate[] = [];
  for (const base of bases) {
    let items = [...base];
    const addBest = (options: ScoredItem[]) => {
      let best: ScoredItem | null = null;
      let bestVal = -Infinity;
      for (const o of options) {
        const v = o.score + 1.5 * harmony([...items, o]) + coherence([...items, o]);
        if (v > bestVal) { bestVal = v; best = o; }
      }
      if (best) items = [...items, best];
    };
    if (wantOuter && outers.length) addBest(outers);
    if (shoes.length) addBest(shoes);

    const itemScore = items.reduce((a, i) => a + i.score, 0) / items.length;
    const h = harmony(items);
    const coh = coherence(items);
    const cf = contextFit(items, ctx);
    const ids = items.map((i) => i.item.id);
    // A look sharing two or more pieces with one they turned down is the same look.
    const hist = taste.rejectedSets.some((r) => overlap(r, ids) >= Math.min(2, r.length)) ? -2.5 : 0;

    const reasons: string[] = [];
    if (h >= 0.75) reasons.push('the colours sit together easily');
    else if (h >= 0.55) reasons.push('a balanced colour pairing');
    if (cf.reason) reasons.push(cf.reason);
    for (const i of items) for (const r of i.reasons.slice(0, 2)) if (!reasons.includes(r)) reasons.push(r);

    out.push({
      id: ids.join('+'),
      items,
      score: itemScore + 1.6 * h + coh + cf.score + hist,
      breakdown: { items: itemScore, harmony: h, coherence: coh, context: cf.score, history: hist },
      reasons: reasons.slice(0, 5),
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

// ── 4. Diversified ranking ──────────────────────────────────────────────────

/** Maximal marginal relevance: each next pick trades a little score for being different. */
export function diversify(cands: Candidate[], k: number, lambda = 0.9): Candidate[] {
  const chosen: Candidate[] = [];
  const rest = [...cands];
  while (chosen.length < k && rest.length) {
    let bestI = 0;
    let bestV = -Infinity;
    rest.forEach((c, i) => {
      // Judge sameness on the garments that define a look; shared shoes or a
      // shared coat don't make two outfits the same idea.
      const core = (x: Candidate) => x.items.filter((s) => s.slot === 'top' || s.slot === 'bottom' || s.slot === 'onepiece').map((s) => s.item.id);
      const ids = core(c);
      const sim = chosen.length
        ? Math.max(...chosen.map((p) => overlap(ids, core(p)) / Math.max(ids.length, 1)))
        : 0;
      const v = c.score - lambda * 3 * sim;
      if (v > bestV) { bestV = v; bestI = i; }
    });
    chosen.push(rest.splice(bestI, 1)[0]);
  }
  // Diversity decided *which* looks; show them best-first.
  return chosen.sort((a, b) => b.score - a.score);
}
