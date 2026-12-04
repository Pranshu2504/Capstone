import Anthropic from '@anthropic-ai/sdk';

import { env } from './env.js';

/**
 * The only model ZORA uses. Deliberately a constant: no environment override
 * and no fallback to another model.
 */
export const CLAUDE_MODEL = 'claude-haiku-5-5';

export const isStylistConfigured = Boolean(env.anthropicApiKey);

/**
 * Claude client for the two AI features: reading a garment photo into
 * structured metadata, and styling outfits from the wardrobe.
 *
 * Null when ANTHROPIC_API_KEY is unset — every caller degrades rather than
 * throwing, so the app stays usable with no key at all. The SDK retries
 * rate limits and server errors itself.
 */
const claude: Anthropic | null = isStylistConfigured
  ? new Anthropic({ apiKey: env.anthropicApiKey!, timeout: 60_000, maxRetries: 2 })
  : null;

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
type ImageType = (typeof IMAGE_TYPES)[number];

/** Constraints structured outputs rejects; callers validate the values themselves. */
const UNSUPPORTED = new Set(['minimum', 'maximum', 'multipleOf', 'minLength', 'maxLength', 'minItems', 'maxItems']);

function toOutputSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(toOutputSchema);
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === 'properties') {
      // Property names are data, not keywords: keep them all.
      out[key] = Object.fromEntries(Object.entries(value as object).map(([k, v]) => [k, toOutputSchema(v)]));
    } else if (!UNSUPPORTED.has(key)) {
      out[key] = toOutputSchema(value);
    }
  }
  if (out.type === 'object') out.additionalProperties = false;
  return out;
}

/**
 * One call that returns JSON matching `schema`. Throws on any failure; callers
 * catch and fall back.
 */
export async function generateJson<T>(args: {
  system: string;
  prompt: string;
  schema: Record<string, unknown>;
  image?: { base64: string; mimeType: string };
  effort?: 'low' | 'medium';
}): Promise<T> {
  if (!claude) throw new Error('Claude is not configured (set ANTHROPIC_API_KEY).');

  const content: Anthropic.ContentBlockParam[] = [];
  if (args.image) {
    const mimeType = args.image.mimeType as ImageType;
    if (!IMAGE_TYPES.includes(mimeType)) throw new Error(`Claude can't read ${args.image.mimeType} images.`);
    content.push({ type: 'image', source: { type: 'base64', media_type: mimeType, data: args.image.base64 } });
  }
  content.push({ type: 'text', text: args.prompt });

  const response = await claude.messages.create({
    model: CLAUDE_MODEL,
    // Room for thinking as well as the answer.
    max_tokens: 8000,
    system: args.system,
    messages: [{ role: 'user', content }],
    output_config: {
      effort: args.effort ?? 'low',
      format: { type: 'json_schema', schema: toOutputSchema(args.schema) as Record<string, unknown> },
    },
  });

  if (response.stop_reason === 'refusal') throw new Error('Claude declined this request.');
  if (response.stop_reason === 'max_tokens') throw new Error('Claude ran out of room before finishing.');
  // A response can start with thinking blocks, so pick the text by type.
  const text = response.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
  if (!text) throw new Error('Claude returned an empty response.');
  try {
    // ZORA's copy doesn't use em dashes, and the model likes them.
    return JSON.parse(text.replace(/\s*(\u2014|\\u2014)\s*/g, ', ')) as T;
  } catch {
    throw new Error(`Claude returned non-JSON output: ${text.slice(0, 200)}`);
  }
}
