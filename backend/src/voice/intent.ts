/**
 * Turns what someone said into things the app can do. Claude (Haiku) reads the
 * request against their wardrobe; if it isn't set up or fails, the rules in
 * rules.ts cover the common commands. Either way the result is checked here:
 * only known actions, only clothes that exist.
 */
import { generateJson, isStylistConfigured } from '../lib/claude.js';
import { parseBasic } from './rules.js';
import { ACTION_TYPES, SCREENS, type Action, type Command, type Piece, type Turn } from './types.js';

const SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string', description: 'One or two short spoken sentences. No markdown, no lists.' },
    actions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: [...ACTION_TYPES] },
          target: { type: 'string', description: 'Depends on type; empty if unused' },
          text: { type: 'string', description: 'Depends on type; empty if unused' },
          itemIds: { type: 'array', items: { type: 'string' } },
          date: { type: 'string', description: 'YYYY-MM-DD, empty if unused' },
        },
        required: ['type', 'target', 'text', 'itemIds', 'date'],
      },
    },
  },
  required: ['reply', 'actions'],
};

const SYSTEM = `You are ZORA, the voice assistant inside a wardrobe and smart-mirror app.
Turn the request into app actions and say briefly what you are doing.

Actions:
- navigate: open a screen. target = ${SCREENS.join(' | ')}
- closet_show: show clothes in the closet. target = all|tops|bottoms|dresses|outerwear|other, text = search words (or empty)
- suggest: outfit ideas or shopping advice. text = their request in full
- wear_today: pick an outfit and save it as today's look. text = the occasion (or empty)
- try_on: try clothes on. itemIds = ids from the wardrobe list
- check_fit: will it fit them. itemIds
- set_status: a piece went to the wash, is clean, or isn't here. itemIds, target = laundry|available|away
- laundry_done: all the washing is back
- fit_feedback: how a piece fits when worn. itemIds, target = good|tight|loose
- set_size: they tell you a piece's size. itemIds = that one piece, text = the size as said
- mirror_connect: pair with the mirror. text = the 6-digit code if they said it, else empty
- mirror_view: target = on|off
- mirror_clear: take the try-on off
- compare: side-by-side looks on the mirror. target = keep|show|hide
- mirror_snapshot: photo of what's on the mirror
- mirror_disconnect: unpair the mirror
- add_clothes: add to closet. target = camera|gallery|link, text = a URL if given
- plan_day: put a plan on the calendar. date = YYYY-MM-DD, text = short label
- delete_item: remove clothes from the closet. itemIds
- theme: target = light|dark
- sign_out
- stop_listening: they want you to stop

Rules:
- Use only ids from the wardrobe list. If what they name isn't there, or more
  than one piece fits and they meant one, do not act: ask which in the reply.
- Questions you can answer from the wardrobe list (how many, what colours) need
  no action; just answer.
- If you cannot do something, say so plainly and return no actions. Never claim
  you did something that has no action.
- The app asks for confirmation before deleting, unpairing or signing out, so
  phrase those as about to happen, not done.`;

const NEEDS_ITEMS = new Set(['try_on', 'check_fit', 'set_size', 'set_status', 'fit_feedback', 'delete_item']);

export function clean(command: Command, pieces: Piece[]): Command {
  const owned = new Set(pieces.map((p) => p.id));
  const actions: Action[] = [];
  for (const a of (command.actions ?? []).slice(0, 4)) {
    if (!ACTION_TYPES.includes(a.type)) continue;
    const itemIds = [...new Set((a.itemIds ?? []).filter((id) => owned.has(id)))].slice(0, 6);
    if (NEEDS_ITEMS.has(a.type) && !itemIds.length) continue;
    if (a.type === 'compare' && !['keep', 'show', 'hide'].includes(a.target ?? '')) continue;
    if (a.type === 'fit_feedback' && !['good', 'tight', 'loose'].includes(a.target ?? '')) continue;
    if (a.type === 'set_status' && !['laundry', 'available', 'away'].includes(a.target ?? '')) continue;
    if (a.type === 'set_size' && !a.text?.trim()) continue;
    if (a.type === 'navigate' && !SCREENS.includes(a.target as never)) continue;
    if (a.type === 'theme' && a.target !== 'light' && a.target !== 'dark') continue;
    if (a.type === 'plan_day' && (!/^\d{4}-\d{2}-\d{2}$/.test(a.date ?? '') || !a.text?.trim())) continue;
    const code = (a.text ?? '').replace(/\D/g, '');
    actions.push({
      type: a.type,
      target: (a.target ?? '').trim(),
      text: a.type === 'mirror_connect' ? (code.length === 6 ? code : '') : (a.text ?? '').trim().slice(0, 500),
      itemIds,
      date: a.date ?? '',
    });
  }
  const lostAll = (command.actions?.length ?? 0) > 0 && !actions.length;
  return {
    reply: lostAll ? "I couldn't match that to anything in your closet. Which piece did you mean?" : command.reply?.trim().slice(0, 600) || 'Okay.',
    actions,
  };
}

export async function understand(text: string, pieces: Piece[], today: string, history: Turn[] = [], allowAi = true): Promise<Command & { brain: 'claude' | 'rules' }> {
  if (isStylistConfigured && allowAi) {
    try {
      const weekday = new Date(`${today}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
      const prompt = [
        `TODAY ${weekday} ${today}`,
        `WARDROBE (${pieces.length})\n${pieces.slice(0, 200).map((p) => `${p.id} | ${p.name} | ${p.category} | ${p.colorName} | ${p.fabric}${p.status && p.status !== 'available' ? ` | ${p.status}` : ''}`).join('\n') || 'empty'}`,
        history.length ? `EARLIER\n${history.slice(-6).map((t) => `${t.role}: ${t.text}`).join('\n')}` : '',
        `REQUEST\n${text}`,
      ].filter(Boolean).join('\n\n');
      const result = await generateJson<Command>({ system: SYSTEM, schema: SCHEMA, prompt, effort: 'low' });
      return { ...clean(result, pieces), brain: 'claude' };
    } catch (err) {
      console.error('[voice] Claude could not read the command, using rules:', err instanceof Error ? err.message.slice(0, 200) : err);
    }
  }
  return { ...clean(parseBasic(text, pieces, today), pieces), brain: 'rules' };
}
