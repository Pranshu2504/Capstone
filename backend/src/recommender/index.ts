/**
 * ZORA's recommender: context + profile + history in, ranked looks from the
 * person's own wardrobe and shopping suggestions out.
 *
 * Hybrid by design. The engine (engine.ts) does candidate generation and
 * scoring deterministically, so it always answers, explains itself and never
 * suggests clothes that are not owned. Claude then acts as the stylist on
 * the shortlist: it re-ranks the candidates with taste the rules cannot
 * encode and writes the words — but it can only choose among candidate ids,
 * and every id it returns is checked.
 */
import type { User, WardrobeItem } from '@prisma/client';

import { generateJson, isStylistConfigured } from '../lib/claude.js';
import { buildContext, type RecContext } from './context.js';
import {
  assemble,
  diversify,
  features,
  learnTaste,
  scoreItem,
  type Candidate,
  type HistoryOutfit,
  type Prefs,
  type Taste,
} from './engine.js';
import { buildQuery, findGaps, gapsToSuggestions, storeLinks, type ShoppingSuggestion } from './shopping.js';

export { buildContext, occasionFromText } from './context.js';
export type { Prefs, HistoryOutfit } from './engine.js';

export interface Look {
  id: string;
  rank: number;
  headline: string;
  subhead: string;
  itemIds: string[];
  reasons: string[];
  stylingNote: string;
  score: number;
  /** 0–100, for a match badge. Relative to the other looks, not absolute truth. */
  match: number;
  breakdown: Candidate['breakdown'];
}

export interface Recommendation {
  context: RecContext;
  looks: Look[];
  shopping: ShoppingSuggestion[];
  /** What the taste model has learned, so the app can show it. */
  taste: { likedLooks: number; passedLooks: number; favouriteColors: string[]; avoidedColors: string[] };
  aiGenerated: boolean;
  /** Why the AI stylist did or did not run: 'ok', 'off' (no key), or a short failure reason. Never contains secrets. */
  aiStatus: string;
}

export interface RecommendInput {
  /** False once today's AI allowance is used: the engine ranks on its own. */
  allowAi?: boolean;
  user: User;
  items: WardrobeItem[];
  history: HistoryOutfit[];
  context: RecContext;
  prefs?: Prefs;
  /** How many looks to return. */
  count?: number;
}

// ── Wording without AI ──────────────────────────────────────────────────────

const shortName = (n: string) => n.toLowerCase().replace(/\b(cotton|slim|regular|fit|crew ?neck|t-?shirt)\b/g, '').replace(/\s+/g, ' ').trim();

export function fallbackWords(c: Candidate, ctx: RecContext): Pick<Look, 'headline' | 'subhead' | 'stylingNote'> {
  const lead = c.items[0];
  const second = c.items[1];
  const fest = ctx.festivals.find((f) => f.daysAway <= 2);
  return {
    headline: second ? `${shortName(lead.item.name)} + ${shortName(second.item.name)}` : shortName(lead.item.name),
    subhead: [
      fest?.daysAway === 0 ? `for ${fest.name}` : `for ${ctx.occasion === 'indian' ? 'a festive day' : ctx.occasion}`,
      fest && fest.daysAway > 0 ? `${fest.name} ${fest.daysAway === 1 ? 'tomorrow' : `in ${fest.daysAway} days`}` : '',
      ctx.tempC != null ? `${Math.round(ctx.tempC)}°` : '',
    ].filter(Boolean).join(' · '),
    stylingNote: fest?.note ?? (ctx.formality >= 4 ? 'Keep accessories polished and minimal.' : 'Keep it easy and let one piece lead.'),
  };
}

// ── Claude as stylist on the shortlist ──────────────────────────────────────

export const SHOPPING_SCHEMA = {
  type: 'array',
  description: 'Up to 4 things worth buying that fill a real gap and work with what they own',
  items: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'e.g. "Maroon silk blend kurta"' },
      category: { type: 'string', enum: ['Tops', 'Bottoms', 'Dresses', 'Outerwear', 'Shoes', 'Accessories'] },
      color: { type: 'string' },
      searchTerms: { type: 'string', description: 'Plain product words for a store search, no brand, no gender' },
      reason: { type: 'string' },
      priceHint: { type: 'string', description: 'Typical Indian price band, e.g. "₹1,200 – ₹2,500"' },
      pairsWith: { type: 'array', items: { type: 'string' }, description: 'Wardrobe item ids it completes' },
    },
    required: ['title', 'category', 'color', 'searchTerms', 'reason', 'priceHint', 'pairsWith'],
  },
};

const SCHEMA = {
  type: 'object',
  properties: {
    looks: {
      type: 'array',
      description: 'Best first. Only candidate ids from the list.',
      items: {
        type: 'object',
        properties: {
          candidateId: { type: 'string' },
          headline: { type: 'string', description: 'Two to five lowercase words naming the look' },
          subhead: { type: 'string', description: 'Short line: what it is for and how it feels' },
          reasons: { type: 'array', items: { type: 'string' }, description: 'Two to four specific reasons: colours, occasion, weather, their taste' },
          stylingNote: { type: 'string', description: 'One concrete tip for wearing it' },
        },
        required: ['candidateId', 'headline', 'subhead', 'reasons', 'stylingNote'],
      },
    },
    shopping: SHOPPING_SCHEMA,
  },
  required: ['looks', 'shopping'],
};

const SYSTEM = `You are ZORA, a personal stylist for an Indian user.

You receive: their profile, what the recommender learned from their history,
the day's context (date, season, weather, festivals, plans), a shortlist of
candidate outfits built only from clothes they own, and gaps in their
wardrobe.

Your job:
1. Re-rank the candidates and return the best ones (as many as asked), using
   real styling judgement: colour harmony, the occasion, the weather, the
   festival, their undertone and taste, and what they said yes or no to.
2. Write each look's words: specific to these pieces, never generic.
3. Suggest a few things to buy that fill real gaps and pair with pieces they
   own. Keep it practical for Indian high-street stores.

Hard rules:
- Use only candidateId values from the shortlist. Never invent clothes.
- pairsWith may only contain wardrobe item ids from the list.
- Respect the "never suggest" list completely.
- Treat the festivals listed as fact. You may mention another Indian festival
  only if you are certain of its date; otherwise say nothing about it.
- Lowercase headlines. No mention of being an AI or of receiving a list.`;

export function describeItem(s: Candidate['items'][number]): string {
  const i = s.item;
  return [
    `id=${i.id}`,
    `"${i.name}"`,
    i.category,
    `${i.colorName} (${s.family})`,
    i.fabric,
    i.pattern ? `pattern ${i.pattern}` : '',
    i.formality != null ? `formality ${i.formality}/5` : '',
    s.ethnic ? 'ethnic' : '',
    `worn ${i.timesWorn}×`,
  ].filter(Boolean).join(', ');
}

export function describeProfile(user: User, taste: Taste): string {
  const age = user.birthDate ? Math.floor((Date.now() - user.birthDate.getTime()) / 31_557_600_000) : null;
  const fav = [...taste.family].filter(([, v]) => v > 0.15).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const dis = [...taste.family].filter(([, v]) => v < -0.15).map(([k]) => k);
  return [
    user.shopsFor ? `shops for ${user.shopsFor}` : '',
    age ? `age ${age}` : '',
    user.city ? `lives in ${user.city}` : '',
    user.occupation ? `${user.occupation}${user.dressCode ? `, dress code ${user.dressCode}` : ''}` : '',
    user.fitPreference ? `prefers ${user.fitPreference} fit` : '',
    user.topSize || user.bottomSize || user.shoeSize ? `sizes: top ${user.topSize ?? '?'}, bottom ${user.bottomSize ?? '?'}, shoes ${user.shoeSize ?? '?'}` : '',
    user.weightKg ? `${user.weightKg} kg` : '',
    user.chestCm || user.waistCm ? `chest ${user.chestCm ?? '?'} cm, waist ${user.waistCm ?? '?'} cm` : '',
    user.palette?.length ? `palette: ${user.palette.join(', ')}` : '',
    user.favoritesBrand ? `favourite brand: ${user.favoritesBrand}` : '',
    user.lifestyle?.length ? `days happen at: ${user.lifestyle.join(', ')}` : '',
    user.relationshipStatus ? `relationship: ${user.relationshipStatus}` : '',
    user.heightCm ? `${user.heightCm} cm` : '',
    user.skinUndertone ? `${user.skinUndertone} undertone` : '',
    user.temperatureFeel && user.temperatureFeel !== 'neutral' ? `runs ${user.temperatureFeel}` : '',
    user.moodKeywords.length ? `style words: ${user.moodKeywords.join(', ')}` : '',
    user.occasions?.length ? `dresses up for: ${user.occasions.join(', ')}` : '',
    user.avoid?.length ? `NEVER suggest: ${user.avoid.join(', ')}` : '',
    `history: liked ${taste.likedCount} looks, passed on ${taste.rejectedCount}`,
    fav.length ? `colours they reach for: ${fav.join(', ')}` : '',
    dis.length ? `colours they pass on: ${dis.join(', ')}` : '',
  ].filter(Boolean).join('\n');
}

export function describeContext(ctx: RecContext): string {
  return [
    `date: ${ctx.weekday} ${ctx.date} (${ctx.season})`,
    ctx.tempC != null ? `weather: ${Math.round(ctx.tempC)}°C ${ctx.weatherSummary ?? ''}`.trim() : '',
    `occasion: ${ctx.occasion} (from ${ctx.occasionSource}), target formality ${ctx.formality}/5`,
    ctx.plan ? `on the calendar: "${ctx.plan}"` : '',
    ctx.festivals.length
      ? `festivals: ${ctx.festivals.map((f) => `${f.name} ${f.daysAway === 0 ? 'today' : `in ${f.daysAway} days`}: ${f.note}`).join('; ')}`
      : '',
    ctx.weddingSeason ? 'it is Indian wedding season' : '',
  ].filter(Boolean).join('\n');
}

export type RawShopping = { title: string; category: string; color: string; searchTerms: string; reason: string; priceHint: string; pairsWith: string[] };

/** The model's shopping ideas with store links. ids: how it referred to a piece → the piece's id. */
export function toShopping(user: User, raw: RawShopping[] | undefined, ids: Map<string, string>): ShoppingSuggestion[] {
  return (raw ?? []).slice(0, 4).map((s) => {
    const query = buildQuery(user, s.searchTerms, s.color);
    return {
      title: s.title,
      category: s.category,
      color: s.color,
      reason: s.reason,
      priceHint: s.priceHint,
      query,
      pairsWith: (s.pairsWith ?? []).map((x) => ids.get(x)).filter((x): x is string => Boolean(x)),
      links: storeLinks(query),
    };
  });
}

export function tasteSummary(taste: Taste): Recommendation['taste'] {
  return {
    likedLooks: taste.likedCount,
    passedLooks: taste.rejectedCount,
    favouriteColors: [...taste.family].filter(([, v]) => v > 0.15).sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, 4),
    avoidedColors: [...taste.family].filter(([, v]) => v < -0.15).map(([k]) => k).slice(0, 4),
  };
}

async function stylistPass(
  input: RecommendInput,
  shortlist: Candidate[],
  taste: Taste,
  gaps: ReturnType<typeof findGaps>,
  count: number,
): Promise<{ looks: Look[]; shopping: ShoppingSuggestion[] } | null> {
  const { user, items, context: ctx } = input;
  const owned = new Set(items.map((i) => i.id));
  // Short labels (L1, L2…) instead of long compound ids: easier for the model to copy exactly.
  const label = (i: number) => `L${i + 1}`;
  const byId = new Map(shortlist.map((c, i) => [label(i), c]));

  const text = [
    `PROFILE\n${describeProfile(user, taste)}`,
    `TODAY\n${describeContext(ctx)}`,
    input.prefs?.notes?.trim() ? `THEIR OWN WORDS\n"${input.prefs.notes.trim()}"` : '',
    `CANDIDATES (engine score, higher is better)\n${shortlist
      .map((c, i) => `candidateId=${label(i)} score=${c.score.toFixed(2)}\n${c.items.map((s) => `  - ${describeItem(s)}`).join('\n')}`)
      .join('\n')}`,
    gaps.length ? `WARDROBE GAPS\n${gaps.map((g) => `- ${g.reason} (idea: ${g.color} ${g.want})`).join('\n')}` : 'WARDROBE GAPS\nnone obvious',
    `Return the best ${count} looks.`,
  ].filter(Boolean).join('\n\n');

  const res = await generateJson<{
    looks: { candidateId: string; headline: string; subhead: string; reasons: string[]; stylingNote: string }[];
    shopping: { title: string; category: string; color: string; searchTerms: string; reason: string; priceHint: string; pairsWith: string[] }[];
  }>({ system: SYSTEM, schema: SCHEMA, prompt: text, effort: 'low' });

  const seen = new Set<string>();
  const looks: Look[] = [];
  for (const l of res.looks ?? []) {
    const c = byId.get(String(l.candidateId).trim().toUpperCase());
    if (!c || seen.has(c.id)) continue; // invented or duplicate — drop it
    seen.add(c.id);
    looks.push({
      id: c.id,
      rank: looks.length + 1,
      headline: l.headline?.trim() || fallbackWords(c, ctx).headline,
      subhead: l.subhead?.trim() || fallbackWords(c, ctx).subhead,
      itemIds: c.items.map((s) => s.item.id),
      reasons: (l.reasons ?? []).filter(Boolean).slice(0, 4),
      stylingNote: l.stylingNote ?? '',
      score: c.score,
      match: 0,
      breakdown: c.breakdown,
    });
    if (looks.length >= count) break;
  }
  if (!looks.length) return null;

  const shopping = toShopping(user, res.shopping, new Map([...owned].map((id) => [id, id])));
  return { looks, shopping };
}

// ── Orchestration ───────────────────────────────────────────────────────────

/** Spreads scores over 60–98 so a match badge means something relative. */
export function withMatch(looks: Look[]): Look[] {
  if (!looks.length) return looks;
  const max = Math.max(...looks.map((l) => l.score));
  const min = Math.min(...looks.map((l) => l.score));
  return looks.map((l) => ({ ...l, match: Math.round(max === min ? 92 : 70 + ((l.score - min) / (max - min)) * 28) }));
}

export async function recommend(input: RecommendInput): Promise<Recommendation> {
  const { user, items, history, context: ctx, prefs = {}, count = 3 } = input;

  const taste = learnTaste(items, history);
  const scored = items.map((i) => scoreItem(features(i), ctx, user, taste, prefs));
  const candidates = assemble(scored, ctx, taste);
  const shortlist = diversify(candidates, Math.max(count * 2, 6));
  const gaps = findGaps(user, scored, ctx);

  const tasteOut = tasteSummary(taste);

  const useAi = isStylistConfigured && input.allowAi !== false;
  let aiStatus = useAi ? 'skipped' : isStylistConfigured ? 'daily limit reached' : 'off';
  if (useAi && shortlist.length) {
    try {
      const ai = await stylistPass(input, shortlist, taste, gaps, count);
      if (ai) {
        return {
          context: ctx,
          looks: withMatch(ai.looks),
          shopping: ai.shopping.length ? ai.shopping : gapsToSuggestions(user, gaps),
          taste: tasteOut,
          aiGenerated: true,
          aiStatus: 'ok',
        };
      }
      console.warn('[recommender] Claude returned no valid looks; using the engine ranking.');
      aiStatus = 'no valid looks returned';
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[recommender] Claude pass failed:', message);
      // Keep it short and free of anything key-like; this goes to the client.
      aiStatus = `failed: ${message.replace(/sk-ant-[0-9A-Za-z_-]+/g, '[key]').slice(0, 160)}`;
    }
  }

  const looks: Look[] = shortlist.slice(0, count).map((c, i) => ({
    id: c.id,
    rank: i + 1,
    ...fallbackWords(c, ctx),
    itemIds: c.items.map((s) => s.item.id),
    reasons: c.reasons.slice(0, 4),
    score: c.score,
    match: 0,
    breakdown: c.breakdown,
  }));

  return { context: ctx, looks: withMatch(looks), shopping: gapsToSuggestions(user, gaps), taste: tasteOut, aiGenerated: false, aiStatus };
}
