/**
 * "What to buy": finds gaps in the wardrobe for this person's life and the
 * season ahead, and turns each into a shopping suggestion with links.
 *
 * Links are store *search* URLs built here from a query — never URLs a model
 * wrote — so they always open a real results page on Myntra, Flipkart, AJIO
 * or Amazon, and nothing pretends to be a specific product we have checked.
 */
import type { User } from '@prisma/client';

import { colorFamily, type ColorFamily } from './color.js';
import type { RecContext } from './context.js';
import type { ScoredItem } from './engine.js';

export interface StoreLink {
  store: 'Myntra' | 'Flipkart' | 'AJIO' | 'Amazon';
  url: string;
}

export interface ShoppingSuggestion {
  title: string;
  category: string;
  color: string;
  reason: string;
  priceHint: string;
  query: string;
  /** Wardrobe items it would complete a look with. */
  pairsWith: string[];
  links: StoreLink[];
}

export interface Gap {
  key: string;
  category: string;
  /** Short description used to build the search query. */
  want: string;
  color: string;
  reason: string;
  priceHint: string;
  pairsWith: string[];
}

const gender = (user: User) =>
  user.shopsFor === 'menswear' ? 'men' : user.shopsFor === 'womenswear' ? 'women' : '';

export function storeLinks(query: string): StoreLink[] {
  const q = query.trim().replace(/\s+/g, ' ');
  const enc = encodeURIComponent(q);
  const slug = q.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return [
    { store: 'Myntra', url: `https://www.myntra.com/${slug}?rawQuery=${enc}` },
    { store: 'Flipkart', url: `https://www.flipkart.com/search?q=${enc}` },
    { store: 'AJIO', url: `https://www.ajio.com/search/?text=${enc}` },
    { store: 'Amazon', url: `https://www.amazon.in/s?k=${enc}` },
  ];
}

/** "white" + "white leather sneakers" → "white leather sneakers", not "white white …". */
export function withColor(color: string, want: string): string {
  return want.toLowerCase().includes(color.toLowerCase()) ? want : `${color} ${want}`;
}

export function buildQuery(user: User, want: string, color: string): string {
  return [gender(user), withColor(color, want)].filter(Boolean).join(' ');
}

/** Colours that flatter each undertone, used when suggesting what to add. */
const UNDERTONE_PICKS: Record<string, string[]> = {
  warm: ['olive', 'mustard', 'rust', 'camel', 'cream'],
  cool: ['navy', 'emerald', 'burgundy', 'charcoal', 'powder blue'],
  neutral: ['navy', 'olive', 'white', 'beige', 'maroon'],
};

/** Finds what is missing, most important first. Pure and deterministic. */
export function findGaps(user: User, scored: ScoredItem[], ctx: RecContext): Gap[] {
  const gaps: Gap[] = [];
  const has = (pred: (s: ScoredItem) => boolean) => scored.some((s) => !s.blocked && pred(s));
  const best = (pred: (s: ScoredItem) => boolean, n = 2) =>
    scored.filter((s) => !s.blocked && pred(s)).sort((a, b) => b.score - a.score).slice(0, n).map((s) => s.item.id);
  const g = gender(user);
  const ownedFamilies = new Set<ColorFamily>(scored.map((s) => s.family));

  // Festivals coming up and nothing ethnic to wear.
  const fest = ctx.festivals.find((f) => f.ethnic);
  const ethnicNeeded = fest || ctx.occasion === 'indian' || (ctx.weddingSeason && (user.occasions ?? []).some((o) => /wedding|festiv|puja|indian/i.test(o)));
  if (ethnicNeeded && !has((s) => s.ethnic && (s.slot === 'top' || s.slot === 'onepiece'))) {
    const color = fest?.colors[0] ?? 'maroon';
    gaps.push({
      key: 'ethnic',
      category: g === 'men' ? 'Tops' : 'Dresses',
      want: g === 'men' ? 'silk blend kurta' : g === 'women' ? 'festive kurta set' : 'festive ethnic kurta',
      color,
      reason: fest
        ? `${fest.name} is ${fest.daysAway === 0 ? 'today' : `in ${fest.daysAway} day${fest.daysAway === 1 ? '' : 's'}`} and there's no ethnic wear in your wardrobe.`
        : 'Wedding season is on and your wardrobe has no ethnic wear.',
      priceHint: '₹1,200 – ₹3,500',
      pairsWith: best((s) => s.slot === 'bottom' || s.slot === 'shoes'),
    });
  }

  if (!has((s) => s.slot === 'shoes')) {
    gaps.push({
      key: 'shoes',
      category: 'Shoes',
      want: ctx.formality >= 3.5 ? 'leather loafers' : 'white leather sneakers',
      color: ctx.formality >= 3.5 ? 'brown' : 'white',
      reason: 'No shoes in your wardrobe yet, so every look is missing its last piece.',
      priceHint: '₹1,500 – ₹4,000',
      pairsWith: best((s) => s.slot === 'bottom'),
    });
  }

  const t = ctx.tempC ?? 25;
  if (t <= 18 && !has((s) => s.slot === 'outer')) {
    gaps.push({
      key: 'outer',
      category: 'Outerwear',
      want: user.dressCode && /formal|business/.test(user.dressCode) ? 'wool blend overcoat' : 'quilted jacket',
      color: 'navy',
      reason: `It's around ${Math.round(t)}° and you have nothing to layer over a look.`,
      priceHint: '₹2,000 – ₹6,000',
      pairsWith: best((s) => s.slot === 'top'),
    });
  }

  if ((ctx.formality >= 4 || /formal|business/.test(user.dressCode ?? '')) && !has((s) => (s.item.formality ?? 0) >= 4 && (s.slot === 'outer' || s.slot === 'top'))) {
    gaps.push({
      key: 'formal',
      category: 'Outerwear',
      want: g === 'women' ? 'tailored blazer' : 'single breasted blazer',
      color: 'charcoal',
      reason: 'Nothing in your wardrobe is dressy enough for formal days.',
      priceHint: '₹2,500 – ₹7,000',
      pairsWith: best((s) => s.slot === 'bottom' || s.slot === 'top'),
    });
  }

  const tops = scored.filter((s) => s.slot === 'top').length;
  const bottoms = scored.filter((s) => s.slot === 'bottom').length;
  if (tops >= 3 && bottoms <= 1) {
    gaps.push({
      key: 'bottoms',
      category: 'Bottoms',
      want: user.fitPreference === 'relaxed' || user.fitPreference === 'oversized' ? 'relaxed fit chinos' : 'slim fit chinos',
      color: ownedFamilies.has('beige') ? 'olive' : 'beige',
      reason: `You have ${tops} tops but only ${bottoms} bottom${bottoms === 1 ? '' : 's'} — one versatile pair multiplies your outfits.`,
      priceHint: '₹900 – ₹2,500',
      pairsWith: best((s) => s.slot === 'top', 3),
    });
  } else if (bottoms >= 3 && tops <= 1) {
    gaps.push({
      key: 'tops',
      category: 'Tops',
      want: 'oxford shirt',
      color: 'white',
      reason: `You have ${bottoms} bottoms but only ${tops} top${tops === 1 ? '' : 's'}.`,
      priceHint: '₹800 – ₹2,200',
      pairsWith: best((s) => s.slot === 'bottom', 3),
    });
  }

  // A flattering colour they own none of.
  const picks = UNDERTONE_PICKS[user.skinUndertone ?? 'neutral'] ?? UNDERTONE_PICKS.neutral;
  const missing = picks.find((c) => !ownedFamilies.has(colorFamily('#000000', c)));
  if (missing) {
    gaps.push({
      key: 'color',
      category: 'Tops',
      want: g === 'women' ? (tops > bottoms ? 'knit top' : 'linen shirt') : tops > bottoms ? 'knit polo' : 'linen shirt',
      color: missing,
      reason: `${missing[0].toUpperCase()}${missing.slice(1)} suits ${user.skinUndertone ? `a ${user.skinUndertone} undertone` : 'most skin tones'} and you don't own anything in it yet.`,
      priceHint: '₹700 – ₹2,000',
      pairsWith: best((s) => s.slot === 'bottom'),
    });
  }

  return gaps.slice(0, 5);
}

export function gapsToSuggestions(user: User, gaps: Gap[]): ShoppingSuggestion[] {
  return gaps.map((gp) => {
    const query = buildQuery(user, gp.want, gp.color);
    const t = withColor(gp.color, gp.want);
    return {
      title: `${t[0].toUpperCase()}${t.slice(1)}`,
      category: gp.category,
      color: gp.color,
      reason: gp.reason,
      priceHint: gp.priceHint,
      query,
      pairsWith: gp.pairsWith,
      links: storeLinks(query),
    };
  });
}
