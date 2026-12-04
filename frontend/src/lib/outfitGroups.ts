/**
 * The ways saved looks are sorted in the Closet. Nothing extra is stored: each
 * is worked out from the look and the pieces in it (their colours, occasions,
 * fabrics, seasons and formality). A look can sit under more than one value.
 */
import type { ApiOutfit, ApiWardrobeItem } from '@/api/types';
import { addDays, localISODate } from '@/lib/dates';

export type GroupKey = 'occasion' | 'colour' | 'vibe' | 'weather' | 'season' | 'dresscode' | 'time' | 'rotation';

export interface OutfitGroup {
  key: GroupKey;
  title: string;
  /** The values, in the order shown. */
  order: string[];
  of: (look: ApiOutfit) => string[];
}

const OCCASIONS: Record<string, string> = {
  office: 'Work',
  casual: 'Everyday',
  date: 'Date night',
  events: 'Party',
  indian: 'Festive',
  formal: 'Formal',
  travel: 'Travel',
  workout: 'Workout',
  campus: 'Campus',
};

/** Values carried by at least `share` of the pieces; failing that, the commonest. */
function common(pieces: ApiWardrobeItem[], read: (p: ApiWardrobeItem) => string[], share = 0.5): string[] {
  const counts = new Map<string, number>();
  for (const p of pieces) for (const v of new Set(read(p))) counts.set(v, (counts.get(v) ?? 0) + 1);
  const strong = [...counts].filter(([, n]) => n >= pieces.length * share).map(([v]) => v);
  if (strong.length) return strong;
  const best = [...counts].sort((a, b) => b[1] - a[1])[0];
  return best ? [best[0]] : [];
}

const occasionsOf = (look: ApiOutfit) => {
  const own = look.occasion?.toLowerCase();
  const raw = own && OCCASIONS[own] ? [own] : common(look.itemDetails, (p) => p.occasions);
  return raw.map((o) => OCCASIONS[o]).filter(Boolean);
};

type Family = 'neutral' | 'earth' | 'blue' | 'green' | 'red' | 'bright';

function family(hex: string): Family {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 'neutral';
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  const light = (max + min) / 2;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * light - 1));
  if (d < 0.09 || sat < 0.14 || light < 0.1 || (light > 0.75 && d < 0.25)) return 'neutral';
  const hue = (60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4)) % 360;
  if (hue >= 15 && hue < 70) return light < 0.62 ? 'earth' : 'bright';
  if (hue >= 70 && hue < 175) return hue < 100 && light < 0.45 ? 'earth' : 'green';
  if (hue >= 175 && hue < 260) return 'blue';
  return light > 0.6 || (sat > 0.75 && light > 0.45) ? 'bright' : 'red';
}

const COLOUR_NAMES: Record<Family, string> = { neutral: 'Neutrals', earth: 'Earth tones', blue: 'Blues', green: 'Greens', red: 'Reds & wines', bright: 'Brights' };

function coloursOf(look: ApiOutfit): string[] {
  const families = look.itemDetails.map((p) => family(p.color));
  const accents = [...new Set(families.filter((f) => f !== 'neutral'))];
  if (!accents.length) return [COLOUR_NAMES.neutral];
  return accents.map((f) => COLOUR_NAMES[f]);
}

const formalityOf = (look: ApiOutfit) => {
  const scores = look.itemDetails.map((p) => p.formality).filter((f): f is number => typeof f === 'number');
  return scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 3;
};

function vibesOf(look: ApiOutfit): string[] {
  const pieces = look.itemDetails;
  const occasions = occasionsOf(look);
  const words = pieces.flatMap((p) => [p.name, p.fabric, ...(p.styleTags ?? [])]).join(' ').toLowerCase();
  const vibes: string[] = [];
  if (pieces.every((p) => family(p.color) === 'neutral' || family(p.color) === 'earth')) vibes.push('Minimal');
  if (occasions.includes('Work') || formalityOf(look) >= 3.8) vibes.push('Classic');
  if (/denim|jeans|sneaker|tee|utility|hoodie/.test(words)) vibes.push('Street');
  if (/dress|skirt|satin|lace|floral/.test(words) && occasions.some((o) => o === 'Date night' || o === 'Party')) vibes.push('Romantic');
  if (/kurta|saree|lehenga|ethnic/.test(words) || occasions.includes('Festive')) vibes.push('Ethnic');
  if (occasions.includes('Workout') || /sport|active|track/.test(words)) vibes.push('Sporty');
  if (/silk|satin|suede|heel/.test(words)) vibes.push('Glam');
  return vibes.length ? vibes : ['Relaxed'];
}

function weatherOf(look: ApiOutfit): string[] {
  const words = look.itemDetails.map((p) => `${p.fabric} ${p.category} ${p.name}`).join(' ').toLowerCase();
  if (/wool|coat|sweater|fleece|knit/.test(words)) return ['Cold days'];
  if (/jacket|denim|leather jacket|outerwear/.test(words)) return ['Mild days'];
  if (/linen|cotton|slip|shorts/.test(words)) return ['Hot days'];
  return ['Mild days'];
}

const SEASONS: Record<string, string> = { spring: 'Spring', summer: 'Summer', autumn: 'Autumn', winter: 'Winter' };

export const OUTFIT_GROUPS: OutfitGroup[] = [
  { key: 'occasion', title: 'Occasion', order: Object.values(OCCASIONS), of: occasionsOf },
  { key: 'colour', title: 'Colour', order: Object.values(COLOUR_NAMES), of: coloursOf },
  { key: 'vibe', title: 'Vibe', order: ['Minimal', 'Classic', 'Street', 'Romantic', 'Glam', 'Ethnic', 'Sporty', 'Relaxed'], of: vibesOf },
  { key: 'weather', title: 'Weather', order: ['Hot days', 'Mild days', 'Cold days'], of: weatherOf },
  { key: 'season', title: 'Season', order: Object.values(SEASONS), of: (l) => common(l.itemDetails, (p) => p.seasons ?? []).map((s) => SEASONS[s]).filter(Boolean) },
  { key: 'dresscode', title: 'Dress code', order: ['Casual', 'Smart casual', 'Formal'], of: (l) => [formalityOf(l) < 2.6 ? 'Casual' : formalityOf(l) < 3.8 ? 'Smart casual' : 'Formal'] },
  { key: 'time', title: 'Time of day', order: ['Daytime', 'Evening'], of: (l) => [occasionsOf(l).some((o) => o === 'Date night' || o === 'Party' || o === 'Festive') ? 'Evening' : 'Daytime'] },
  {
    key: 'rotation',
    title: 'Rotation',
    order: ['Today', 'Coming up', 'Past week', 'From the archive'],
    of: (l) => {
      const date = l.date.slice(0, 10);
      const today = localISODate();
      return [date === today ? 'Today' : date > today ? 'Coming up' : date >= localISODate(addDays(new Date(), -7)) ? 'Past week' : 'From the archive'];
    },
  },
];

/** A group's values that have at least one look, with the looks under each. */
export function sorted(group: OutfitGroup, looks: ApiOutfit[]): { value: string; looks: ApiOutfit[] }[] {
  const tagged = looks.map((look) => ({ look, values: group.of(look) }));
  return group.order.map((value) => ({ value, looks: tagged.filter((t) => t.values.includes(value)).map((t) => t.look) })).filter((v) => v.looks.length);
}

/** Search over a look's name, its values in every group, and its pieces. */
export function outfitMatches(look: ApiOutfit, query: string): boolean {
  const known = [look.headline, look.occasion, ...OUTFIT_GROUPS.flatMap((g) => g.of(look)), ...look.itemDetails.flatMap((p) => [p.name, p.colorName, p.fabric])]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean).every((w) => known.includes(w));
}
