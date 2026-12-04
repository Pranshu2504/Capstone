/**
 * What to put on the person, independent of provider, and how each provider
 * likes to be asked for it.
 */
import type { Garment } from '@/mirror/protocol';

/** A garment from the wardrobe/photo, several worn together, or a free-text description. */
export interface Look {
  garment: Garment | null;
  /** 2–4 garments worn at the same time (a shirt and trousers, …). */
  outfit?: Garment[];
  /** Free text, e.g. "a red leather jacket". Set when there is no garment. */
  text?: string;
}

/** Garments with a known slot, ordered head to toe: tops, then bottoms. */
export function orderOutfit(garments: Garment[]): Garment[] {
  const rank: Record<Slot, number> = { top: 0, outfit: 1, bottom: 2 };
  return garments
    .map((g, i) => ({ g, i }))
    .sort((a, b) => rank[slotFor(a.g)] - rank[slotFor(b.g)] || a.i - b.i)
    .map(({ g }) => g);
}

/** "a red T-shirt and yellow trousers" */
function listGarments(garments: Garment[]): string {
  const parts = garments.map(describe);
  return parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

type Slot = 'top' | 'bottom' | 'outfit';

export function slotFor(g: Garment): Slot {
  const t = `${g.category ?? ''} ${g.name}`.toLowerCase();
  if (/dress|jumpsuit|romper|one-?piece|saree|sari|gown/.test(t)) return 'outfit';
  if (/bottom|pant|trouser|jean|chino|jogger|legging|skirt|short/.test(t)) return 'bottom';
  return 'top';
}

/**
 * "a navy wool overshirt": colour and fabric folded into the name without
 * repeats. Nothing else: the long auto-written description mentions things
 * like buttons, prints and pendants, and the models add them as accessories.
 */
export function describe(g: Garment): string {
  const name = g.name.trim();
  const lower = name.toLowerCase();
  const adjectives = [g.colorName, g.fabric]
    .filter((s): s is string => Boolean(s && s.trim()))
    .filter((s) => !lower.includes(s.toLowerCase()));
  const phrase = [...adjectives, name].join(' ');
  // "trousers", "jeans", "shoes" take no article.
  const plural = /(trousers|pants|jeans|shorts|leggings|chinos|joggers|tights|shoes|sneakers|boots|socks)$/i.test(name);
  const article = plural ? '' : /^[aeiou]/i.test(phrase) ? 'an ' : 'a ';
  return `${article}${phrase}`;
}

const withArticle = (t: string) => (/^(a|an|the|my|some)\s/i.test(t) ? t : `a ${t}`);

/** Short label for the screen's "Trying on" chip. */
export function lookLabel(look: Look): string {
  if (look.outfit?.length) return look.outfit.map((g) => g.name).join(' + ');
  return look.garment?.name ?? look.text ?? '';
}

// ── Decart: "Substitute the current top with …" (the form its docs use) ───────

const DECART_SLOT: Record<Slot, string> = { top: 'top', bottom: 'pants', outfit: 'outfit' };

export function decartPrompt(look: Look): string {
  // Decart's guide: full looks use one "Substitute the outfit with …" action.
  if (look.outfit?.length) return `Substitute the outfit with ${listGarments(orderOutfit(look.outfit))}.`;
  if (look.text) {
    const t = look.text.trim();
    if (/^(substitute|replace|change|swap|wear|put|dress)/i.test(t)) return t;
    return `Substitute the current top with ${withArticle(t)}`;
  }
  const g = look.garment!;
  return `Substitute the current ${DECART_SLOT[slotFor(g)]} with ${describe(g)}`;
}

// ── iKawn: short, one change, restate what stays (its prompt guidelines) ──────

const IKAWN_AREA: Record<Slot, string> = {
  top: 'upper-body clothes',
  bottom: 'lower-body clothing',
  outfit: 'clothing',
};

/**
 * With a reference image the prompt is empty: just the image. iKawn then uses
 * its own clothing-only instruction (replace the clothing, keep the person,
 * face, hair, pose, lighting and background), and its docs warn that extra
 * words "can introduce unwanted changes", which is where stray accessories
 * came from. An empty string, not undefined: the SDK otherwise reuses the
 * last prompt of the session. Without an image the session is a
 * prompt-driven edit and has to describe the garment.
 */
export function ikawnPrompt(look: Look, hasReference: boolean): string {
  if (hasReference) return '';
  const keep = 'Keep the person, face, pose and background unchanged.';
  if (look.outfit?.length) {
    return `Replace the clothing with ${listGarments(orderOutfit(look.outfit))}, worn together. ${keep}`;
  }
  if (look.text) {
    const t = look.text.trim();
    if (/^(substitute|replace|change|swap|keep)/i.test(t)) return t;
    return `Replace only the clothing with ${withArticle(t)}. ${keep}`;
  }
  const g = look.garment!;
  const area = IKAWN_AREA[slotFor(g)];
  return `Replace only the ${area} with ${describe(g)}. ${keep}`;
}
