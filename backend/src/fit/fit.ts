/**
 * Will it fit? Compares a garment's size with what the person wears. It only
 * ever advises: try-on works whatever the answer.
 *
 * Size charts differ between brands, so the answer carries how sure it is, uses
 * what the person has told us about a brand first, and says to check the chart
 * whenever a conversion is involved.
 */
import { LETTERS, parseSize, type Area, type Size } from './size.js';

export interface Body {
  shopsFor?: string | null;
  topSize?: string | null;
  bottomSize?: string | null;
  shoeSize?: string | null;
  chestCm?: number | null;
  waistCm?: number | null;
  heightCm?: number | null;
  weightKg?: number | null;
  fitPreference?: string | null;
  /** { "zara": { "top": "L" } } — sizes the person says they wear in a brand. */
  brandSizes?: unknown;
}

export interface Garment {
  name: string;
  category: string;
  sizeLabel?: string | null;
  brand?: string | null;
  /** What they said after wearing it; beats any estimate. */
  fitFeedback?: string | null;
}

export type FitStatus =
  /** Should fit. */
  | 'fits'
  /** Might not fit: show a warning. */
  | 'warning'
  /** Draped or one-size: nothing to check. */
  | 'not_needed'
  /** We need the garment's size. */
  | 'need_size'
  /** We need something about the person. */
  | 'need_profile'
  /** The size is written in a way we can't read. */
  | 'unreadable';

export interface Fit {
  status: FitStatus;
  verdict?: 'too_small' | 'slightly_small' | 'good' | 'slightly_big' | 'too_big' | 'different_range';
  title: string;
  message: string;
  confidence?: 'high' | 'medium' | 'low';
  area?: Area;
  garmentSize?: string;
  yourSize?: string;
  brand?: string;
}

const DRAPED = /\b(saree|sari|dupatta|shawl|stole|scarf|wrap|dhoti|lungi|veshti|mundu|turban|pagdi|odhni|chunni)s?\b/i;
const UNSIZED = /\b(bag|handbag|backpack|clutch|wallet|watch|sunglass(es)?|earrings?|necklace|bracelet|bangles?|jewell?ery|tie|pocket square|cap|hat|perfume)\b/i;

const SEWN = /\b(blouse|shirt|t-?shirt|tee|top|dress|gown|jacket|coat|blazer|kurta|kurti|trousers?|pants?|jeans?|skirt|shorts|lehenga|sweater|hoodie|sweatshirt|polo|jumpsuit|vest|cardigan)s?\b/i;

export function sizingFor(g: Pick<Garment, 'name' | 'category'>): { area: Area } | { none: string } {
  const category = g.category.toLowerCase();
  // "Saree blouse", "tie-dye shirt" and "cap sleeve top" are sewn pieces: the sewn word wins.
  const sewn = SEWN.test(g.name);
  // A saree sold "with blouse piece" is still a saree.
  const sareeFirst = /\b(saree|sari)\b/i.test(g.name) && !/\b(blouse|petticoat)\b/i.test(g.name.split(/\b(with|and)\b/i)[0]);
  const draped = DRAPED.exec(g.name);
  if (draped && (!sewn || sareeFirst)) {
    const what = draped[1].toLowerCase();
    const blouse = /saree|sari/.test(what) ? ' Check the blouse size separately if it is stitched.' : '';
    return { none: `A ${what} is draped, so there's no size to check.${blouse}` };
  }
  if (category === 'shoes' || /\b(shoes?|sneakers?|loafers?|boots?|heels|sandals?|juttis?|slippers?)\b/i.test(g.name)) return { area: 'shoes' };
  if ((UNSIZED.test(g.name) && !sewn) || (category === 'accessories' && !/\bbelt\b/i.test(g.name))) return { none: "This doesn't come in clothing sizes." };
  if (/\bbelt\b/i.test(g.name)) return { area: 'bottom' };
  if (category === 'bottoms' || (!/\b(set|suit)\b/i.test(g.name) && /\b(jeans|trousers|pants|shorts|skirt|chinos|joggers|leggings|palazzos?)\b/i.test(g.name))) return { area: 'bottom' };
  return { area: 'top' };
}

// ── Charts: body inches per letter, rank 0 (XXS) upwards ────────────────────

type Gender = 'men' | 'women';
const CHART: Record<Gender, Record<'top' | 'bottom', number>> = {
  // inches at rank M (3); each letter is 2 inches.
  men: { top: 40, bottom: 32 },
  women: { top: 36, bottom: 30 },
};

function genderOf(body: Body, garment: Garment): { gender: Gender; assumed: boolean } {
  if (/\b(women|woman|ladies|girls?)\b|saree|kurti|blouse|lehenga|anarkali/i.test(garment.name)) return { gender: 'women', assumed: false };
  if (/\b(men|man|gents|boys?)\b|sherwani/i.test(garment.name)) return { gender: 'men', assumed: false };
  if (body.shopsFor === 'womenswear') return { gender: 'women', assumed: false };
  if (body.shopsFor === 'menswear') return { gender: 'men', assumed: false };
  return { gender: 'men', assumed: true };
}

const toInches = (s: Size, area: 'top' | 'bottom', gender: Gender): number | null => {
  switch (s.kind) {
    case 'letter':
      return CHART[gender][area] + (s.rank - 3) * 2;
    case 'inches':
      return s.value;
    case 'uk':
    case 'us':
    case 'eu': {
      if (gender === 'women') {
        // UK 10 = US 6 = EU 38 = M.
        const uk = s.kind === 'uk' ? s.value : s.kind === 'us' ? s.value + 4 : s.value - 28;
        return uk >= 0 && uk <= 32 ? CHART.women[area] + (uk - 10) : null;
      }
      // Men: UK/US numbers are inches; EU jacket sizes run 10 above, EU waists 16 above.
      if (s.kind === 'eu') return s.value - (area === 'top' ? 10 : 16);
      return s.value >= 26 ? s.value : null;
    }
    default:
      return null;
  }
};

const toUkShoe = (s: Size, gender: Gender): number | null => {
  if (s.kind !== 'shoe') return null;
  if (s.system === 'uk') return s.value;
  if (s.system === 'us') return s.value - (gender === 'women' ? 2 : 1);
  return s.value - (gender === 'women' ? 33 : 34);
};

/** A rough top/bottom letter from height and weight. Low confidence by design. */
function estimateRank(body: Body): number | null {
  if (!body.heightCm || !body.weightKg) return null;
  const bmi = body.weightKg / (body.heightCm / 100) ** 2;
  const base = bmi < 18.5 ? 1.5 : bmi < 21.5 ? 2.4 : bmi < 24.5 ? 3.3 : bmi < 27.5 ? 4.2 : bmi < 31 ? 5.2 : bmi < 35 ? 6.4 : 7.5;
  return base + (body.heightCm >= 183 ? 0.5 : body.heightCm <= 158 ? -0.5 : 0);
}

const brandKey = (b: string) => b.toLowerCase().replace(/[^a-z0-9]/g, '');

export function brandSize(body: Body, brand: string | null | undefined, area: Area): string | null {
  if (!brand || !body.brandSizes || typeof body.brandSizes !== 'object') return null;
  const entry = (body.brandSizes as Record<string, Record<string, unknown>>)[brandKey(brand)];
  const v = entry?.[area];
  return typeof v === 'string' && v.trim() ? v : null;
}

export { brandKey };

interface Reference {
  size?: Size;
  inches?: number;
  shown: string;
  source: 'brand' | 'size' | 'measurement' | 'estimate';
}

function reference(body: Body, area: Area, brand: string | null | undefined, gender: Gender): Reference | null {
  const inBrand = parseSize(brandSize(body, brand, area), area);
  if (inBrand) return { size: inBrand, shown: inBrand.label, source: 'brand' };
  const stated = parseSize(area === 'top' ? body.topSize : area === 'bottom' ? body.bottomSize : body.shoeSize, area);
  if (stated && stated.kind !== 'free' && stated.kind !== 'kids') return { size: stated, shown: stated.label, source: 'size' };
  if (area === 'shoes') return null;
  const cm = area === 'top' ? body.chestCm : body.waistCm;
  if (cm) return { inches: cm / 2.54, shown: `${cm} cm ${area === 'top' ? 'chest' : 'waist'}`, source: 'measurement' };
  const rank = estimateRank(body);
  if (rank === null) return null;
  return { inches: CHART[gender][area] + (rank - 3) * 2, shown: `about ${LETTERS[Math.round(rank)]}`, source: 'estimate' };
}

const AREA_WORD: Record<Area, string> = { top: 'top', bottom: 'bottom (waist)', shoes: 'shoe' };

export function assessFit(body: Body, garment: Garment): Fit {
  const brand = garment.brand?.trim() || undefined;
  const sizing = sizingFor(garment);
  if ('none' in sizing) return { status: 'not_needed', title: 'No size needed', message: sizing.none, brand };
  const { area } = sizing;
  const label = garment.sizeLabel?.trim();
  const said = garment.fitFeedback;
  if (said === 'good' || said === 'tight' || said === 'loose') {
    const known = { area, brand, garmentSize: label, confidence: 'high' as const };
    if (said === 'good') return { ...known, status: 'fits', verdict: 'good', title: 'Fits you', message: 'You told us this one fits.' };
    return { ...known, status: 'warning', verdict: said === 'tight' ? 'slightly_small' : 'slightly_big', title: said === 'tight' ? "It's tight on you" : "It's loose on you", message: `You told us this one is ${said}.` };
  }
  if (!label) return { status: 'need_size', area, brand, title: 'What size is it?', message: 'Add the size to check whether it should fit you.' };

  const size = parseSize(label, area);
  if (!size) {
    const example = area === 'shoes' ? 'UK 8 or EU 42' : area === 'bottom' ? 'M, 32 or 32W' : 'M, 40 or UK 10';
    return { status: 'unreadable', area, brand, garmentSize: label, title: "Couldn't read that size", message: `"${label}" isn't a format I know. Enter it like ${example}, or check the brand's size chart.` };
  }
  if (size.kind === 'free') {
    return { status: 'not_needed', area, brand, garmentSize: label, title: 'Free size', message: 'Sold as one size. If it is fitted, check the measurements listed for it.' };
  }
  if (size.kind === 'kids') {
    return { status: 'warning', verdict: 'different_range', confidence: 'high', area, brand, garmentSize: label, title: "Might not fit: it's a children's size", message: `${label} is a children's size.` };
  }

  const { gender, assumed } = genderOf(body, garment);
  const ref = reference(body, area, brand, gender);
  if (!ref) {
    const need = area === 'shoes' ? 'your shoe size' : `your ${area === 'top' ? 'top size or chest' : 'bottom size or waist'}, or your height and weight`;
    return { status: 'need_profile', area, brand, garmentSize: label, title: 'Tell us your size', message: `Add ${need} to your profile to check the fit.` };
  }

  /** Difference in whole sizes: negative means the garment is smaller. */
  let steps: number | null = null;
  let converted = false;
  if (area === 'shoes') {
    const g = toUkShoe(size, gender);
    const mine = ref.size ? toUkShoe(ref.size, gender) : null;
    if (g !== null && mine !== null) {
      steps = g - mine;
      converted = size.kind === 'shoe' && ref.size?.kind === 'shoe' && size.system !== ref.size.system;
    }
  } else if (size.kind === 'letter' && ref.size?.kind === 'letter') {
    steps = size.rank - ref.size.rank;
  } else {
    const g = toInches(size, area, gender);
    const mine = ref.inches ?? (ref.size ? toInches(ref.size, area, gender) : null);
    if (g !== null && mine !== null) {
      steps = (g - mine) / 2;
      converted = !ref.size || ref.size.kind !== size.kind;
    }
  }
  if (steps === null) {
    return { status: 'unreadable', area, brand, garmentSize: label, yourSize: ref.shown, title: "Can't compare those sizes", message: `I can't line up ${label} with ${ref.shown}. Check the brand's size chart.` };
  }

  const confidence: Fit['confidence'] =
    ref.source === 'estimate' ? 'low' : ref.source === 'brand' && !converted ? 'high' : converted ? (assumed ? 'low' : 'medium') : brand ? 'medium' : 'high';
  // A rough estimate shouldn't raise the alarm over a single size.
  const slack = ref.source === 'estimate' ? 1 : area === 'shoes' ? 0.25 : 0.6;
  const roomy = body.fitPreference === 'oversized' || body.fitPreference === 'relaxed';
  const verdict: NonNullable<Fit['verdict']> =
    steps < -1.4 ? 'too_small' : steps < -slack ? 'slightly_small' : steps <= slack || (roomy && area !== 'shoes' && steps <= 1.2) ? 'good' : steps <= 1.4 ? 'slightly_big' : 'too_big';

  const yours = ref.source === 'brand' ? `${ref.shown} in ${brand}` : ref.source === 'estimate' ? `${ref.shown}, estimated from your height and weight` : ref.shown;
  const caveats = [
    ref.source !== 'brand' && brand ? `Sizes vary by brand, so check ${brand}'s size chart.` : '',
    converted && !brand ? 'This compares different size systems, so check the size chart.' : '',
    ref.source === 'estimate' ? `Add your ${AREA_WORD[area]} size for a better answer.` : '',
    assumed && converted ? 'Say whether you shop menswear or womenswear for a better answer.' : '',
  ].filter(Boolean).join(' ');
  const compare = `This is ${label}; you wear ${yours}.`;
  const titles: Record<string, string> = {
    too_small: 'Might not fit: too small',
    slightly_small: 'Might be tight',
    good: 'Should fit',
    slightly_big: 'Might be loose',
    too_big: 'Might not fit: too big',
  };
  return {
    status: verdict === 'good' ? 'fits' : 'warning',
    verdict,
    confidence,
    area,
    brand,
    garmentSize: label,
    yourSize: ref.shown,
    title: titles[verdict],
    message: `${compare}${caveats ? ` ${caveats}` : ''}`,
  };
}

/**
 * What wearing a branded piece teaches about their size in that brand: the same
 * size if it fits, one step up if tight, one down if loose. Null if there is no
 * sensible next size.
 */
export function learnedSize(label: string, area: Area, feel: 'good' | 'tight' | 'loose'): string | null {
  const size = parseSize(label, area);
  if (!size || size.kind === 'free' || size.kind === 'kids') return null;
  if (feel === 'good') return label.trim();
  const up = feel === 'tight' ? 1 : -1;
  switch (size.kind) {
    case 'letter':
      return LETTERS[size.rank + up] ?? null;
    case 'inches':
      return /cm/i.test(label) ? `${Math.round((size.value + 2 * up) * 2.54)} cm` : String(size.value + 2 * up);
    case 'shoe':
      return `${size.system.toUpperCase()} ${size.value + up}`;
    default:
      return `${size.kind.toUpperCase()} ${size.value + 2 * up}`;
  }
}
