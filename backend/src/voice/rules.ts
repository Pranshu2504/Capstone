/**
 * The no-AI command reader: plain patterns for the things people ask for most.
 * Used when Claude isn't set up or doesn't answer.
 */
import type { Action, Command, Piece } from './types.js';

const one = (reply: string, action?: Action): Command => ({ reply, actions: action ? [action] : [] });

/** Words for a kind of garment → words that identify it in a piece. */
const KINDS: [RegExp, RegExp][] = [
  [/\bt-?shirts?\b|\btees?\b/, /t-?shirt|\btee\b/],
  [/\bshirts?\b/, /(?<!t-)(?<!t)shirt/],
  [/\btops?\b/, /\btops?\b/],
  [/\bjeans?\b/, /jean|denim/],
  [/\b(pants?|trousers?)\b/, /pant|trouser|chino|jean/],
  [/\bskirts?\b/, /skirt/],
  [/\bshorts?\b/, /\bshorts?\b/],
  [/\bdress(es)?\b/, /dress|gown/],
  [/\b(saree|sari)s?\b/, /saree|sari/],
  [/\bkurtas?\b/, /kurta/],
  [/\bblazers?\b/, /blazer/],
  [/\bjackets?\b/, /jacket/],
  [/\bcoats?\b/, /coat/],
  [/\b(sweaters?|pullovers?)\b/, /sweater|knit|pullover/],
  [/\bhoodies?\b/, /hoodie/],
  [/\bshoes?\b|\bsneakers?\b|\bloafers?\b/, /shoe|sneaker|loafer|boot|heel/],
];
const COLOURS = ['black', 'white', 'blue', 'navy', 'red', 'green', 'olive', 'brown', 'beige', 'cream', 'grey', 'gray', 'pink', 'yellow', 'mustard', 'orange', 'purple', 'maroon', 'tan', 'camel', 'gold', 'silver', 'teal', 'ivory', 'rust', 'khaki', 'emerald'];
const FILLER = new Set(['a', 'an', 'the', 'my', 'on', 'in', 'to', 'me', 'it', 'this', 'that', 'try', 'wear', 'show', 'mirror', 'please', 'can', 'you', 'i', 'want', 'and', 'with', 'of', 'from', 'closet', 'wardrobe', 'delete', 'remove', 'put']);

/** Pieces matching one phrase ("blue shirt"): best-scoring ones only. */
export function matchPieces(phrase: string, pieces: Piece[]): Piece[] {
  const p = phrase.toLowerCase();
  const kinds = KINDS.filter(([said]) => said.test(p)).map(([, has]) => has);
  // "t-shirt" also contains the word shirt: the more specific kind wins.
  const wanted = /\bt-?shirts?\b|\btees?\b/.test(p) ? kinds.slice(0, 1) : kinds;
  const colours = COLOURS.filter((c) => new RegExp(`\\b${c}\\b`).test(p));
  const words = p.split(/[^a-z]+/).filter((w) => w.length > 2 && !FILLER.has(w));
  const scored = pieces.map((piece) => {
    const hay = `${piece.name} ${piece.category} ${piece.colorName} ${piece.fabric}`.toLowerCase();
    if (wanted.length && !wanted.some((k) => k.test(hay))) return { piece, score: 0 };
    if (colours.length && !colours.some((c) => hay.includes(c === 'gray' ? 'grey' : c) || hay.includes(c))) return { piece, score: 0 };
    return { piece, score: words.filter((w) => hay.includes(w.replace(/s$/, ''))).length + (wanted.length ? 1 : 0) + colours.length };
  });
  const best = Math.max(0, ...scored.map((s) => s.score));
  return best ? scored.filter((s) => s.score === best).map((s) => s.piece) : [];
}

/** "try on the blue shirt and black jeans" → one piece per phrase, or a question. */
function pick(phrase: string, pieces: Piece[]): { ids: string[]; ask?: string } {
  const ids: string[] = [];
  for (const part of phrase.split(/\band\b|\bwith\b|,/).map((s) => s.trim()).filter(Boolean)) {
    const found = matchPieces(part, pieces);
    if (!found.length) {
      if (part.split(/[^a-z]+/).some((w) => w.length > 2 && !FILLER.has(w))) return { ids: [], ask: `I couldn't find "${part.replace(/\b(my|the|please|on|mirror)\b/g, '').trim()}" in your closet.` };
      continue;
    }
    if (found.length > 1) return { ids: [], ask: `Which one: ${found.slice(0, 3).map((f) => f.name).join(', or ')}?` };
    ids.push(found[0].id);
  }
  return ids.length ? { ids } : { ids, ask: 'Which piece should I use?' };
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export function dateFrom(text: string, today: string): string | null {
  const base = new Date(`${today}T00:00:00Z`);
  const add = (n: number) => new Date(base.getTime() + n * 86_400_000).toISOString().slice(0, 10);
  if (/day after tomorrow/.test(text)) return add(2);
  if (/\btomorrow\b/.test(text)) return add(1);
  if (/\btoday\b|\btonight\b/.test(text)) return today;
  const day = WEEKDAYS.findIndex((d) => new RegExp(`\\b${d}\\b`).test(text));
  if (day >= 0) return add((day - base.getUTCDay() + 7) % 7 || 7);
  return null;
}

const SCREEN_WORDS: [RegExp, string, string][] = [
  [/\bhome\b/, 'home', 'home'],
  [/\b(profile|account|my page)\b/, 'me', 'your profile'],
  [/\b(calendar|plan(ner)?|week)\b/, 'plan', 'your plan'],
  [/\bfriends?\b/, 'friends', 'friends'],
  [/\bfor you\b/, 'foryou', 'For you'],
  [/\b(picks|recommendations?)\b/, 'picks', 'your picks'],
  [/\b(ask|chat|assistant)\b/, 'ask', 'the chat'],
  [/\bmirror\b/, 'mirror', 'the mirror'],
  [/\b(personal )?details\b/, 'details', 'your details'],
  [/\b(interview|style quiz)\b/, 'interview', 'the style interview'],
];

export function parseBasic(raw: string, pieces: Piece[], today: string): Command {
  const t = raw.toLowerCase().replace(/[.!?]+$/g, '').trim();
  if (!t) return one("I didn't hear anything.");

  if (/\b(stop listening|go to sleep|be quiet|that's all|thats all)\b/.test(t) || /^(stop|cancel|never ?mind)$/.test(t)) {
    return one('Okay.', { type: 'stop_listening' });
  }
  if (/\b(sign|log) ?(me )?out\b/.test(t)) return one('Signing you out needs a confirmation.', { type: 'sign_out' });
  const theme = /\b(dark|light) (mode|theme)\b/.exec(t)?.[1];
  if (theme) return one(`Switching to ${theme} mode.`, { type: 'theme', target: theme });

  // Comparing looks.
  if (/\b(close|stop|hide|exit)\b.*\bcompar/.test(t)) return one('Closing the comparison.', { type: 'compare', target: 'hide' });
  if (/\b(keep|save|hold)\b.*\b(this|that) (look|one|outfit)\b/.test(t) && !/today/.test(t)) return one('Keeping this look.', { type: 'compare', target: 'keep' });
  if (/\bcompare\b|\bside by side\b/.test(t)) return one('Comparing your looks.', { type: 'compare', target: 'show' });

  // Mirror.
  if (/\b(disconnect|unpair|forget)\b.*\b(mirror|screen)\b/.test(t)) return one('I can unpair the mirror once you confirm.', { type: 'mirror_disconnect' });
  if (/\b(connect|pair|link)\b.*\b(mirror|screen)\b|\b(mirror|pairing) code\b/.test(t)) {
    const digits = t.replace(/\D/g, '');
    const code = digits.length === 6 ? digits : '';
    return one(code ? 'Connecting to your mirror.' : 'Tell me the six digit code on the mirror.', { type: 'mirror_connect', text: code });
  }
  if (/^[\d\s-]+$/.test(t) && t.replace(/\D/g, '').length === 6) return one('Connecting to your mirror.', { type: 'mirror_connect', text: t.replace(/\D/g, '') });
  if (/\b(snapshot|screenshot)\b|\b(take|capture|click)\b.*\b(picture|photo|selfie)\b.*\bmirror\b/.test(t)) return one('Taking a snapshot.', { type: 'mirror_snapshot' });
  if (/\b(turn|switch|shut)\b.*\boff\b.*\bmirror\b|\bmirror\b.*\boff\b|\bsleep the mirror\b/.test(t)) return one('Turning the mirror off.', { type: 'mirror_view', target: 'off' });
  if (/\b(turn|switch)\b.*\bon\b.*\bmirror\b|\b(wake|start)\b.*\bmirror\b|\bmirror\b.*\bon$/.test(t) && !/\btry/.test(t)) return one('Waking the mirror.', { type: 'mirror_view', target: 'on' });
  if (/\b(take (it|that|this|them) off|clear (the )?(mirror|try[- ]?on|outfit)|remove the try[- ]?on|stop (the )?try[- ]?on)\b/.test(t)) return one('Taking it off.', { type: 'mirror_clear' });

  // Laundry.
  if (/\blaundry\b.*\b(done|finished|back)\b|\b(done|finished) (the |my )?laundry\b|\beverything is (clean|washed)\b/.test(t)) return one('Welcome back, clean clothes.', { type: 'laundry_done' });
  const wash =
    /\b(?:put|send|add|move)\s+(.+?)\s+(?:in|into|to)\s+(?:the )?(?:laundry|wash)\b/.exec(t) ??
    /^(.+?)\s+(?:is|are)\s+(?:in (?:the )?(?:laundry|wash)|dirty|being washed)$/.exec(t);
  const clean = /^(.+?)\s+(?:is|are)\s+(?:clean(?: now)?|washed|back(?: from (?:the )?(?:laundry|wash))?)$/.exec(t);
  const gone = /^(.+?)\s+(?:is|are)\s+(?:lent out|not (?:here|available)|at the (?:tailor|dry cleaners?))$/.exec(t) ?? /\b(?:i )?lent\s+(.+?)(?:\s+to\b.*)?$/.exec(t);
  const moved = wash ? { m: wash, to: 'laundry', say: 'Marked as in the laundry.' } : clean ? { m: clean, to: 'available', say: 'Marked as clean.' } : gone ? { m: gone, to: 'away', say: 'Marked as not available.' } : null;
  if (moved) {
    const found = pick(moved.m[1].replace(/\b(put|send|add|move)\b/g, ''), pieces);
    return found.ask ? one(found.ask) : one(moved.say, { type: 'set_status', target: moved.to, itemIds: found.ids });
  }

  // How it actually fits.
  const felt = /^(.+?)\s+(?:is|are|feels?)\s+(?:a bit |too |very |quite )?(tight|small|loose|big)(?: on me)?$|^(.+?)\s+(?:fits?)\s+(?:me )?(?:well|perfectly|great|nicely|fine)$/.exec(t);
  if (felt) {
    const found = pick(felt[1] ?? felt[3], pieces);
    const feel = felt[3] ? 'good' : /tight|small/.test(felt[2]) ? 'tight' : 'loose';
    return found.ask ? one(found.ask) : one('Noted.', { type: 'fit_feedback', target: feel, itemIds: found.ids.slice(0, 1) });
  }

  // Fit.
  const sizing = /\b(?:the |my )?(.+?)\s+(?:is|are)\s+(?:a\s+)?size\s+(.+)$|\b(?:set|mark|save)\s+(?:the )?size (?:of |for )?(?:the |my )?(.+?)\s+(?:to|as)\s+(.+)$/.exec(t);
  if (sizing) {
    const found = pick(sizing[1] ?? sizing[3], pieces);
    const size = (sizing[2] ?? sizing[4]).trim();
    return found.ask ? one(found.ask) : one('Saving that size.', { type: 'set_size', itemIds: found.ids.slice(0, 1), text: size.length <= 3 ? size.toUpperCase() : size });
  }
  if (/\b(fit|fits|fitting)\b/.test(t) && !/\bfit(ness)? (outfit|wear|clothes)\b|\boutfit\b/.test(t)) {
    const found = pick(t.replace(/\b(will|would|does|do|is|check|if|whether|the|fit|fits|fitting|me|on|size)\b/g, ' '), pieces);
    return found.ask ? one(found.ask) : one('Checking the fit.', { type: 'check_fit', itemIds: found.ids });
  }

  // Closet changes.
  if (/\b(delete|remove|throw (out|away))\b/.test(t)) {
    const found = pick(t.replace(/^.*?\b(delete|remove|throw out|throw away)\b/, ''), pieces);
    return found.ask ? one(found.ask) : one('I can remove that once you confirm.', { type: 'delete_item', itemIds: found.ids });
  }
  const url = /https?:\/\/\S+/i.exec(raw)?.[0];
  if (url || /\b(add|upload|import|save)\b.*\b(cloth|clothes|piece|item|shirt|dress|jeans|photo|picture|link|closet|wardrobe)\b/.test(t)) {
    const target = url || /\blink\b/.test(t) ? 'link' : /\b(gallery|photos?|picture)\b/.test(t) && !/\b(camera|take|click)\b/.test(t) ? 'gallery' : 'camera';
    return one(target === 'link' ? 'Opening add from link.' : 'Tap the button to add your photo.', { type: 'add_clothes', target, text: url ?? '' });
  }

  // Try-on.
  const trying = /\btry(ing)?( it| this| that)?[ -]?on\b|\btry (on |the |my )|\bput .* on the mirror\b|\bshow .* on (the )?mirror\b/.exec(t);
  if (trying) {
    const phrase = t.replace(/^.*?\b(try(ing)?( it| this| that)?([ -]?on)?|put|show)\b/, '').replace(/\bon (the |my )?mirror\b/, '');
    const found = pick(phrase, pieces);
    return found.ask ? one(found.ask) : one('Getting that on you.', { type: 'try_on', itemIds: found.ids });
  }

  // Plans.
  if (/\b(plan|schedule|add to (my )?calendar|remind)\b/.test(t)) {
    const date = dateFrom(t, today);
    const label = t
      .replace(/^.*?\b(plan|schedule|remind( me)?( about| of| to)?|add to (my )?calendar)\b/, '')
      .replace(/\b(for|on)?\s*(day after tomorrow|tomorrow|today|tonight|(next )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday))\b/g, '')
      .replace(/^\s*(a|an|the)\s+/, '')
      .trim();
    if (date && label) return one(`Adding ${label} to your plan.`, { type: 'plan_day', date, text: label });
    if (label || date) return one(date ? 'What is the plan for that day?' : 'Which day is that?');
  }

  // Advice.
  if (/\b(wear this|save (it|this) as today)\b|\bpick (me )?(an |my )?outfit for today\b/.test(t)) return one('Picking today’s look.', { type: 'wear_today', text: '' });
  if (/\b(suggest|recommend|style me|what (should|do|can|shall) i (wear|buy)|outfit|ideas?)\b/.test(t) && !/^(open|go to|show)( me)? (my )?(picks|recommendations)/.test(t)) {
    return one('Let me look through your closet.', { type: 'suggest', text: raw.trim() });
  }

  // Closet.
  const count = /\bhow many\b/.test(t);
  const kind = KINDS.find(([said]) => said.test(t));
  const colour = COLOURS.find((c) => new RegExp(`\\b${c}\\b`).test(t));
  if (count) {
    const found = kind || colour ? matchPieces(t, pieces) : pieces;
    return one(`You have ${found.length} ${found.length === 1 ? 'piece' : 'pieces'}${kind || colour ? ' like that' : ''} in your closet.`);
  }
  if (/\b(closet|wardrobe|my clothes)\b/.test(t) || (/\b(show|find|see|check)\b/.test(t) && (kind || colour))) {
    const target = /\btops\b/.test(t) ? 'tops' : /\bbottoms\b/.test(t) ? 'bottoms' : /\bdresses\b/.test(t) ? 'dresses' : 'all';
    const words = [colour, kind && kind[0].exec(t)?.[0].replace(/e?s$/, '')].filter(Boolean).join(' ');
    return one(words ? `Here are your ${words} pieces.` : 'Opening your closet.', { type: 'closet_show', target, text: target === 'all' ? words : '' });
  }
  if (/\b(open|go to|show|take me|check)\b/.test(t)) {
    const screen = SCREEN_WORDS.find(([re]) => re.test(t));
    if (screen) return one(`Opening ${screen[2]}.`, { type: 'navigate', target: screen[1] });
  }
  if (/^(hi|hello|hey)\b|\bwhat can you do\b|\bhelp\b/.test(t)) {
    return one('I can open your closet, suggest outfits, try clothes on the mirror, connect it, add clothes and plan your week.');
  }
  return one("Sorry, I didn't get that. Try something like, suggest an outfit for dinner.");
}
