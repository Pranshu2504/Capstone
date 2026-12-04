// Free first: the built-in rules answer, and the paid AI is only asked when they can't.
import { boot, call, check, claude, done, garment, newGuest } from './harness.js';

claude.reply = () => ({ reply: 'I can’t order food.', actions: [] });
const ask = (g: Record<string, string>, text: string, extra: object = {}) => call('POST', '/api/voice/command', g, { text, today: '2026-12-04', ...extra });

let server = await boot();
try {
  const g = newGuest();
  const coat = (await call('POST', '/api/wardrobe', g, garment('Camel Coat', 'Outerwear'))).body;
  claude.calls.length = 0;
  for (const text of ['open my closet', 'suggest an outfit', 'switch to dark mode', 'what time is it', 'connect the mirror 482913']) {
    const r = await ask(g, text);
    check('free: ' + text, r.body.brain === 'rules' && r.body.actions.length > 0, r.body);
  }
  const followUp = await ask(g, 'put it in the laundry', { lastItemIds: [coat.id] });
  check('"it" works over the API', followUp.body.actions[0]?.itemIds[0] === coat.id, followUp.body);
  check("someone else's piece can't be 'it'", (await ask(newGuest(), 'delete it', { lastItemIds: [coat.id] })).body.actions.length === 0);
  check('no AI calls for any of that', claude.calls.length === 0, claude.calls.length);
  const odd = await ask(g, 'order me a pizza');
  check('only the unclear goes to Claude Haiku', odd.body.brain === 'claude' && claude.calls.length === 1 && claude.calls[0].model === 'claude-haiku-5-5', [odd.body, claude.calls.length]);
} finally {
  server.stop();
}
await new Promise((r) => setTimeout(r, 500));
server = await boot({ VOICE_AI: 'off' });
try {
  claude.calls.length = 0;
  const r = await ask(newGuest(), 'order me a pizza');
  check('VOICE_AI=off: entirely free', r.body.brain === 'rules' && claude.calls.length === 0, r.body);
} finally {
  server.stop();
}
done('brain');
