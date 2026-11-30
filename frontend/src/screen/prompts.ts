/**
 * What to put on the person, independent of provider, and how each provider
 * likes to be asked for it.
 */
import type { Garment } from '@/mirror/protocol';

/** A garment from the wardrobe/photo, or a free-text description from the phone. */
export interface Look {
  garment: Garment | null;
  /** Free text, e.g. "a red leather jacket". Set when there is no garment. */
  text?: string;
}

type Slot = 'top' | 'bottom' | 'outfit';

export function slotFor(g: Garment): Slot {
  const t = `${g.category ?? ''} ${g.name}`.toLowerCase();
  if (/dress|jumpsuit|romper|one-?piece|saree|sari|gown/.test(t)) return 'outfit';
  if (/bottom|pant|trouser|jean|chino|jogger|legging|skirt|short/.test(t)) return 'bottom';
  return 'top';
}

/** "navy wool overshirt" — colour and fabric folded into the name without repeats. */
export function describe(g: Garment): string {
  const name = g.name.trim();
  const lower = name.toLowerCase();
  const adjectives = [g.colorName, g.fabric]
    .filter((s): s is string => Boolean(s && s.trim()))
    .filter((s) => !lower.includes(s.toLowerCase()));
  const phrase = [...adjectives, name].join(' ');
  const detail = g.description?.trim() ? `, ${g.description.trim()}` : '';
  return `${/^[aeiou]/i.test(phrase) ? 'an' : 'a'} ${phrase}${detail}`;
}

const withArticle = (t: string) => (/^(a|an|the|my|some)\s/i.test(t) ? t : `a ${t}`);

/** Short label for the screen's "Trying on" chip. */
export function lookLabel(look: Look): string {
  return look.garment?.name ?? look.text ?? '';
}

// ── Decart: "Substitute the current top with …" (the form its docs use) ───────

const DECART_SLOT: Record<Slot, string> = { top: 'top', bottom: 'pants', outfit: 'outfit' };

export function decartPrompt(look: Look): string {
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
 * With a reference image the image carries the detail, so the prompt only
 * names the area (iKawn's sample prompts). Without one, the session is a
 * prompt-driven edit and has to describe the garment.
 */
export function ikawnPrompt(look: Look, hasReference: boolean): string {
  const keep = 'Keep the person, face, pose and background unchanged.';
  if (look.text) {
    const t = look.text.trim();
    if (/^(substitute|replace|change|swap|keep)/i.test(t)) return t;
    return `Replace only the clothing with ${withArticle(t)}. ${keep}`;
  }
  const g = look.garment!;
  const area = IKAWN_AREA[slotFor(g)];
  if (hasReference) {
    return `Keep the character and background unchanged, only replace ${area} with the reference-image outfit.`;
  }
  return `Replace only the ${area} with ${describe(g)}. ${keep}`;
}
