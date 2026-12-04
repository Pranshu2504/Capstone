import { generateJson, isStylistConfigured } from '../lib/claude.js';

/** What the vision pass reads off one garment photo. */
export interface GarmentAnalysis {
  name: string;
  category: string;
  color: string;
  colorName: string;
  fabric: string;
  pattern: string;
  occasions: string[];
  styleTags: string[];
  seasons: string[];
  /** 1 = loungewear, 5 = black tie. Drives how "dressed up" a pick reads. */
  formality: number;
  description: string;
  /** A person is wearing the garment in this photo. */
  worn?: boolean;
  /** Only if readable in the picture; empty otherwise. */
  sizeLabel?: string;
  brand?: string;
}

/** Kept in sync with the frontend's category rails so items file correctly. */
const CATEGORIES = ['Tops', 'Bottoms', 'Dresses', 'Outerwear', 'Shoes', 'Accessories'];
const OCCASIONS = ['office', 'casual', 'events', 'date', 'travel', 'workout', 'indian', 'formal'];
const SEASONS = ['spring', 'summer', 'autumn', 'winter'];

const SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'Short human name, e.g. "charcoal wool blazer"' },
    category: { type: 'string', enum: CATEGORIES },
    color: { type: 'string', description: 'Dominant colour as a #RRGGBB hex code' },
    colorName: { type: 'string', description: 'Colour name, e.g. "Onyx", "Sand"' },
    fabric: { type: 'string', description: 'Best guess at the material, e.g. "Cotton"' },
    pattern: { type: 'string', description: 'e.g. "solid", "striped", "floral"' },
    occasions: { type: 'array', items: { type: 'string', enum: OCCASIONS } },
    styleTags: {
      type: 'array',
      items: { type: 'string' },
      description: 'Two to four aesthetic descriptors, e.g. "minimal", "structured"',
    },
    seasons: { type: 'array', items: { type: 'string', enum: SEASONS } },
    formality: { type: 'integer', minimum: 1, maximum: 5 },
    description: { type: 'string', description: 'One sentence describing the garment' },
    worn: { type: 'boolean', description: 'True if a real person is wearing the garment in the photo (any visible body, even without a face). False for a garment laid flat, hung up, folded, on a mannequin or a product on its own.' },
    sizeLabel: { type: 'string', description: 'The size, ONLY if printed on a visible tag, label or caption (e.g. "M", "32", "UK 8"). Empty if not visible, or if several sizes are listed. Never estimate.' },
    brand: { type: 'string', description: 'Brand, ONLY if its name or logo text is readable in the picture. Empty otherwise.' },
  },
  required: [
    'name',
    'category',
    'color',
    'colorName',
    'fabric',
    'pattern',
    'occasions',
    'styleTags',
    'seasons',
    'formality',
    'description',
    'worn',
    'sizeLabel',
    'brand',
  ],
  additionalProperties: false,
};

const SYSTEM = `You catalogue clothing for a personal wardrobe app.

Look at the photo and describe the single main garment in it. Be specific and
literal, read the actual colour, cut and material off the image rather than
guessing at a generic version of the item.

Rules:
- "color" must be a #RRGGBB hex sampled from the garment itself, not from the
  background or the person wearing it.
- If several garments are visible, describe the most prominent one only. When a
  person is wearing them, that is the one the photo is framed around.
- formality: 1 loungewear, 2 casual, 3 smart casual, 4 business, 5 black tie.
- Keep "name" lowercase and under five words.`;

/** Falls back to a neutral, clearly-unanalysed item so upload never hard-fails. */
function fallback(): GarmentAnalysis {
  return {
    name: 'new item',
    category: 'Tops',
    color: '#8B8682',
    colorName: 'Unsorted',
    fabric: 'Unknown',
    pattern: 'solid',
    occasions: ['casual'],
    styleTags: [],
    seasons: [],
    formality: 2,
    description: 'Not analysed yet. Add details by hand.',
    worn: false,
  };
}

/**
 * Reads one garment photo into structured metadata.
 *
 * Runs once per upload so the far more frequent recommendation calls can
 * reason over text alone. Any failure (no API key, quota, a photo the model
 * can't parse) degrades to a placeholder the user can edit rather than
 * rejecting the upload.
 */
export async function analyseGarmentPhoto(
  imageBase64: string,
  mimeType: string,
  allowed = true,
): Promise<{ analysis: GarmentAnalysis; analysed: boolean }> {
  if (!isStylistConfigured || !allowed) return { analysis: fallback(), analysed: false };

  try {
    const analysis = await generateJson<GarmentAnalysis>({
      system: SYSTEM,
      schema: SCHEMA,
      image: { base64: imageBase64, mimeType },
      prompt: 'Catalogue this garment.',
    });
    // The output schema can't bound numbers, so do it here.
    analysis.formality = Math.min(5, Math.max(1, Math.round(analysis.formality || 2)));
    return { analysis: { ...fallback(), ...analysis }, analysed: true };
  } catch (err) {
    console.error('[vision] Garment analysis failed:', err instanceof Error ? err.message : err);
    return { analysis: fallback(), analysed: false };
  }
}

// ── Without vision: read what the product's own title says ──────────────────

const CATEGORY_WORDS: [RegExp, string, number][] = [
  [/\b(shoe|sneaker|loafer|boot|heel|sandal|jutti|slipper|flip.?flop)s?\b/i, 'Shoes', 3],
  [/\b(bag|watch|belt|cap|hat|scarf|dupatta|sunglass(es)?|earring|necklace|wallet|tie)s?\b/i, 'Accessories', 3],
  [/\b(jacket|coat|blazer|overshirt|shrug|cardigan|parka|windcheater|nehru)s?\b/i, 'Outerwear', 4],
  [/\b(dress(es)?|gown|saree|sari|lehenga|jumpsuit|anarkali|kurta set|suit set|sherwani)\b/i, 'Dresses', 3],
  [/\b(jeans?|trousers?|pants?|shorts?|skirt|chinos?|joggers?|leggings?|palazzos?|churidar|salwar)\b/i, 'Bottoms', 2],
  [/\b(t-?shirts?|shirts?|tops?|tees?|hoodie|sweatshirt|sweater|kurtas?|kurti|blouse|polo|turtleneck)\b/i, 'Tops', 2],
];
const COLOUR_WORDS: [string, string][] = [
  ['navy', '#1F2A44'], ['black', '#161616'], ['white', '#F4F4F2'], ['off white', '#EFEBE0'], ['ivory', '#EFE6D2'], ['cream', '#EDE3CC'],
  ['beige', '#D8C3A5'], ['brown', '#6B4A33'], ['tan', '#9C6B3F'], ['camel', '#B8895A'], ['khaki', '#9A8F66'], ['olive', '#6B7044'],
  ['grey', '#8B8B90'], ['gray', '#8B8B90'], ['charcoal', '#36363B'], ['maroon', '#6E1E2B'], ['burgundy', '#7A1F2B'], ['wine', '#6E1E3A'],
  ['red', '#C62B33'], ['pink', '#E39AB0'], ['orange', '#DD7A2E'], ['peach', '#EFB29A'], ['mustard', '#C9962E'], ['yellow', '#E5C63D'],
  ['gold', '#C8A24A'], ['green', '#2F7D4F'], ['emerald', '#0F5C46'], ['teal', '#1F7A7A'], ['blue', '#3558B8'], ['indigo', '#22304A'],
  ['purple', '#6B4A9E'], ['lavender', '#B8A8D8'], ['silver', '#BFC2C8'],
];
const FABRICS = ['cotton', 'linen', 'denim', 'wool', 'silk', 'satin', 'leather', 'polyester', 'rayon', 'viscose', 'georgette', 'chiffon', 'velvet', 'knit', 'fleece', 'nylon'];

/**
 * Best-effort details from a product title ("Men Navy Slim Fit Cotton Shirt"),
 * used when the vision pass is unavailable. Returns only what the words say.
 */
export function guessFromText(title: string | null | undefined): Partial<GarmentAnalysis> {
  if (!title) return {};
  const t = title.toLowerCase().replace(/[_-]+/g, ' ');
  const out: Partial<GarmentAnalysis> = {
    name: title.replace(/^buy\s+/i, '').replace(/\s+(online|for (men|women))\b.*$/i, '').slice(0, 60),
    description: 'Added from a link. Check the details.',
  };
  // The last garment word wins ties: in "shirt dress" or "denim jacket" it names the thing.
  let best = -1;
  for (const [re, category] of CATEGORY_WORDS) {
    const m = [...t.matchAll(new RegExp(re.source, 'gi'))].pop();
    if (m && m.index! > best) {
      best = m.index!;
      out.category = category;
    }
  }
  const colour = COLOUR_WORDS.find(([w]) => new RegExp(`\\b${w}\\b`).test(t));
  if (colour) {
    out.color = colour[1];
    out.colorName = colour[0][0].toUpperCase() + colour[0].slice(1);
  }
  const fabric = FABRICS.find((f) => new RegExp(`\\b${f}\\b`).test(t));
  if (fabric) out.fabric = fabric[0].toUpperCase() + fabric.slice(1);
  if (/kurta|saree|lehenga|sherwani|anarkali|jutti/.test(t)) {
    out.occasions = ['indian', 'events'];
    out.formality = 3;
  }
  return out;
}
