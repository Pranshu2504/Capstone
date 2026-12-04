// Ask ZORA answers the message it was given, and only dresses people in their own clothes.
import { boot, call, check, claude, done, garment, newGuest } from './harness.js';

const prompts = () => claude.calls.map((c) => JSON.stringify(c.messages));
const answer = (extra: object) => ({ reply: 'ok', kind: 'answer', looks: [], shopping: [], ...extra });
const look = (itemIds: string[]) => ({ itemIds, headline: 'a look', subhead: 's', reasons: ['r'], stylingNote: 'n' });

const server = await boot();
try {
  const g = newGuest();
  await call('POST', '/api/wardrobe', g, garment('White Shirt', 'Tops'));
  await call('POST', '/api/wardrobe', g, garment('Navy Trousers', 'Bottoms'));
  const ask = (message: string, extra: object = {}) => call('POST', '/api/recommend/ask', g, { message, date: '2026-12-05', time: '16:42', ...extra });

  claude.reply = () => answer({ reply: "It's 4:42 pm.", looks: [look(['W1', 'W2'])] });
  let r = (await ask('what is the time now')).body;
  check('the reply is the stylist\u2019s own answer', r.reply === "It's 4:42 pm." && r.aiGenerated === true, r);
  check('a plain question shows no outfits or shopping', r.looks.length === 0 && r.shopping.length === 0, r);
  const sent = prompts().at(-1)!;
  check('message, time and wardrobe reach Claude Haiku', /what is the time now/.test(sent) && /16:42/.test(sent) && /White Shirt/.test(sent) && /Navy Trousers/.test(sent) && claude.calls.at(-1).model === 'claude-haiku-5-5', sent.slice(0, 600));

  claude.reply = () => answer({ reply: 'Wear this.', kind: 'outfits', looks: [look(['W1', 'W2']), look(['W9', 'W1']), look(['W1'])] });
  r = (await ask('dinner tonight', { history: [{ role: 'user', text: 'something for office' }, { role: 'zora', text: 'try the shirt' }] })).body;
  check('only complete looks from owned clothes', r.looks.length === 1 && r.looks[0].items.length === 2, r.looks);
  check('earlier turns are sent along', /something for office/.test(prompts().at(-1)!));

  claude.reply = () => answer({ kind: 'outfits', looks: [look(['W1', 'W2'])] });
  r = (await ask('warmer', { history: [{ role: 'user', text: 'something for the office' }] })).body;
  check('a follow-up keeps the occasion', r.context.occasion === 'office', r.context);

  claude.reply = () => answer({ kind: 'outfits', looks: [look(['W7'])] });
  r = (await ask('an outfit please')).body;
  check('invented pieces: real looks instead', r.looks.length > 0 && r.looks.every((l: any) => l.items.length === 2), r.looks);

  claude.reply = () => 'not an object';
  r = (await ask('what is the time now')).body;
  check('stylist failing: no outfits passed off as an answer', r.aiGenerated === false && r.looks.length === 0 && /can't answer/.test(r.reply), r);

  claude.reply = () => answer({ reply: 'Your closet is empty so far.' });
  r = (await call('POST', '/api/recommend/ask', newGuest(), { message: 'hello' })).body;
  check('an empty closet still gets a real answer', r.reply === 'Your closet is empty so far.', r);
} finally {
  server.stop();
}
done('ask');
