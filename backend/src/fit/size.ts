/**
 * Reading clothing sizes, however a shop writes them: letters (M, 2XL, "extra
 * large"), chest or waist numbers (40, "32W x 34L", "96 cm"), UK/US/EU sizes,
 * children's ages, shoe sizes and free size. Pure functions.
 */
export type Area = 'top' | 'bottom' | 'shoes';

export type Size =
  | { kind: 'letter'; rank: number; label: string }
  /** A body measurement in inches (chest for tops, waist for bottoms). */
  | { kind: 'inches'; value: number; label: string }
  | { kind: 'uk' | 'us' | 'eu'; value: number; label: string }
  /** A bare shoe number; its system is judged from its range. */
  | { kind: 'shoe'; system: 'uk' | 'us' | 'eu'; value: number; label: string }
  | { kind: 'kids'; label: string }
  | { kind: 'free'; label: string };

export const LETTERS = ['XXS', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL', '6XL'];

const WORDS: [RegExp, string][] = [
  [/^(double|2) ?x ?large$/, '2XL'],
  [/^(triple|3) ?x ?large$/, '3XL'],
  [/^(extra ?extra ?large|xx[ -]?large)$/, '2XL'],
  [/^(extra[ -]?large|x[ -]?large)$/, 'XL'],
  [/^(extra[ -]?small|x[ -]?small)$/, 'XS'],
  [/^small$/, 'S'],
  [/^(medium|med)$/, 'M'],
  [/^large$/, 'L'],
];

function letter(token: string): number | null {
  let t = token.toLowerCase().trim();
  for (const [re, l] of WORDS) if (re.test(t)) t = l.toLowerCase();
  const x = /^(x{1,6})(s|l)$/.exec(t);
  if (x) t = x[2] === 'l' ? (x[1].length === 1 ? 'xl' : `${x[1].length}xl`) : x[1].length === 1 ? 'xs' : 'xxs';
  if (t === '1xl') t = 'xl';
  if (t === '2xs') t = 'xxs';
  const i = LETTERS.findIndex((l) => l.toLowerCase() === t);
  return i >= 0 ? i : null;
}

/** Parses one size as written. Null when it isn't a size we understand. */
export function parseSize(raw: string | null | undefined, area: Area): Size | null {
  if (!raw) return null;
  const label = raw.trim().replace(/\s+/g, ' ').slice(0, 24);
  const t = label.toLowerCase().replace(/^size\s*[:\-]?\s*/, '').replace(/[()[\]]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;

  if (/^(free( ?size)?|one ?size( fits (all|most))?|onesize|os|f|freesize|adjustable)$/.test(t)) return { kind: 'free', label };
  if (/\b\d{1,2}\s*(-|–|to)?\s*\d{0,2}\s*(y|yr|yrs|years?|m|months?)\b/.test(t) && /(y|yr|year|month|\dm\b)/.test(t)) return { kind: 'kids', label };

  const sys = /^(uk|us|eu|ind|in)\s*[-:]?\s*(\d{1,2}(\.5)?)$|^(\d{1,2}(\.5)?)\s*(uk|us|eu)$/.exec(t);
  if (sys) {
    const name = (sys[1] ?? sys[6]) as string;
    const value = Number(sys[2] ?? sys[4]);
    const system = name === 'us' ? 'us' : name === 'eu' ? 'eu' : 'uk';
    if (area === 'shoes') return inShoeRange(system, value) ? { kind: 'shoe', system, value, label } : null;
    return value >= 0 && value <= 62 ? { kind: system, value, label } : null;
  }

  if (area === 'shoes') {
    const n = /^(\d{1,2}(\.5)?)$/.exec(t);
    if (!n) return null;
    const value = Number(n[1]);
    const system = value >= 30 ? 'eu' : 'uk';
    return inShoeRange(system, value) ? { kind: 'shoe', system, value, label } : null;
  }

  const cm = /^(\d{2,3}(\.\d)?)\s*cms?$/.exec(t);
  if (cm) return inches(Number(cm[1]) / 2.54, area, label);
  const waist = /^w\s*(\d{2})(\s*[x/ ]?\s*l\s*\d{2})?$|^(\d{2})\s*w(\s*[x/ ]?\s*\d{2}\s*l?)?$|^(\d{2})\s*x\s*\d{2}$/.exec(t);
  if (waist) return area === 'bottom' ? inches(Number(waist[1] ?? waist[3] ?? waist[5]), area, label) : null;
  const plain = /^(\d{2}(\.5)?)\s*(in|inch|inches|")?$/.exec(t);
  if (plain) return inches(Number(plain[1]), area, label);

  const whole = letter(t);
  if (whole !== null) return { kind: 'letter', rank: whole, label };
  // "M / 38", "L (40)", "XL - Regular", "L Tall": the letter says it.
  const parts = t.split(/\s*[/|,]\s*|\s+-\s+|\s+/);
  const letters = parts.map(letter).filter((r): r is number => r !== null);
  if (new Set(letters).size === 1) return { kind: 'letter', rank: letters[0], label };
  return null;
}

function inches(value: number, area: Area, label: string): Size | null {
  const [min, max] = area === 'bottom' ? [22, 56] : [26, 64];
  return value >= min && value <= max ? { kind: 'inches', value, label } : null;
}

function inShoeRange(system: 'uk' | 'us' | 'eu', v: number): boolean {
  return system === 'eu' ? v >= 30 && v <= 50 : v >= 1 && v <= 16;
}

const SIZE_TOKEN = String.raw`(xxs|xs|s|m|l|xl|xxl|xxxl|[2-6]xl|free ?size|one ?size|extra[ -]?small|extra[ -]?large|small|medium|large|(?:uk|us|eu)\s?\d{1,2}(?:\.5)?|\d{1,2}\s?-\s?\d{1,2}\s?(?:years?|yrs?|y|months?)|w?\d{2}w?(?:\s?x\s?l?\d{2}l?)?|\d{2,3}\s?cm|\d{2})`;

/**
 * The size this link or share is *about*, if it says: a size in the address, or
 * "Size: M" in the text. A page that lists the sizes on offer says nothing
 * about which one was picked, so that returns null.
 */
export function sizeFromText(...texts: (string | null | undefined)[]): string | null {
  for (const raw of texts) {
    if (!raw) continue;
    const url = /https?:\/\/\S+/i.exec(raw)?.[0];
    if (url) {
      try {
        const q = new URL(url).searchParams;
        for (const key of ['size', 'selectedSize', 'selected_size', 'sz', 'variantSize']) {
          const v = q.get(key)?.trim();
          if (v && new RegExp(`^${SIZE_TOKEN}$`, 'i').test(v)) return tidy(v);
        }
      } catch {
        /* not a URL after all */
      }
    }
    const t = raw.replace(/https?:\/\/\S+/gi, ' ');
    if (/(available|select|choose)\s+(a\s+)?sizes?|sizes?\s*[:\-]?\s*(xxs|xs|s|m|l|xl)\s*[,/|]\s*(xs|s|m|l|xl)/i.test(t)) continue;
    const said = new RegExp(String.raw`\bsize\s*(?:is\s*|[:\-=]\s*)?\(?${SIZE_TOKEN}\)?(?![\w'])`, 'gi');
    const found = [...t.matchAll(said)].map((m) => tidy(m[1]));
    if (new Set(found).size === 1) return found[0];
    if (found.length) continue;
    const free = /\b(free ?size|one ?size)\b/i.exec(t);
    if (free) return 'Free Size';
    const age = /\b(\d{1,2}\s?-\s?\d{1,2}\s?(?:years|yrs|months))\b/i.exec(t);
    if (age) return age[1];
    // Product titles often end "… (M)" or "… (UK 8)".
    const tail = /\((xxs|xs|s|m|l|xl|xxl|xxxl|[2-6]xl|(?:uk|us|eu)\s?\d{1,2})\)\s*$/i.exec(t.trim());
    if (tail) return tidy(tail[1]);
  }
  return null;
}

const tidy = (s: string) => (/^(free ?size|one ?size)$/i.test(s) ? 'Free Size' : s.length <= 4 ? s.toUpperCase() : s);

const BRANDS = ['H&M', 'Zara', 'Uniqlo', "Levi's", 'Nike', 'Adidas', 'Puma', 'Roadster', 'HRX', 'Allen Solly', 'Van Heusen', 'Louis Philippe', 'Peter England', 'Biba', 'FabIndia', 'W for Woman', 'Mango', 'Marks & Spencer', 'Tommy Hilfiger', 'Calvin Klein', 'US Polo', 'Jack & Jones', 'Only', 'Vero Moda', 'Snitch', 'Bewakoof', 'Max', 'Westside', 'Global Desi', 'Manyavar', 'Libas', 'Anouk', 'Wrogn', 'Mast & Harbour', 'Bata', 'Woodland', 'Superdry', 'GAP', 'Forever 21', 'Flying Machine', 'Pepe Jeans', 'Spykar', 'Mufti'];

/** A brand we recognise by name in a title. Never guessed. */
export function brandFromText(text: string | null | undefined): string | null {
  if (!text) return null;
  // Short, everyday words only count at the start of a title, where shops put the brand.
  const ordinary = new Set(['Only', 'Max', 'GAP']);
  return (
    BRANDS.find((b) => {
      const name = b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "['’]?");
      return new RegExp(ordinary.has(b) ? `^\\s*(buy\\s+)?${name}(?![\\w])` : `(?<![\\w])${name}(?![\\w])`, ordinary.has(b) ? '' : 'i').test(text);
    }) ?? null
  );
}
