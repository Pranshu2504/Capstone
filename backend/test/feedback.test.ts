import { learnedSize } from '../src/fit/fit.js';
import { clean } from '../src/voice/intent.js';
import { parseBasic } from '../src/voice/rules.js';
import { boot, call, check, done, garment, newGuest } from './harness.js';

for (const [label, area, feel, want] of [['M', 'top', 'good', 'M'], ['M', 'top', 'tight', 'L'], ['M', 'top', 'loose', 'S'], ['6XL', 'top', 'tight', null], ['XXS', 'top', 'loose', null], ['32', 'bottom', 'tight', '34'], ['32W', 'bottom', 'loose', '30'], ['102 cm', 'top', 'tight', '107 cm'], ['UK 8', 'shoes', 'tight', 'UK 9'], ['EU 42', 'shoes', 'loose', 'EU 41'], ['Free Size', 'top', 'good', null], ['??', 'top', 'good', null]] as const) {
  check(`learned ${label} ${feel}`, learnedSize(label, area, feel) === want, learnedSize(label, area, feel));
}
const pieces = [['a', 'Navy Oxford Shirt', 'Tops', 'Navy'], ['c', 'Dark Wash Jeans', 'Bottoms', 'Blue']].map(([id, name, category, colorName]) => ({ id, name, category, colorName, fabric: 'Cotton' }));
for (const [said, type, target, id] of [['the navy shirt is too tight', 'fit_feedback', 'tight', 'a'], ['my dark wash jeans are loose on me', 'fit_feedback', 'loose', 'c'], ['the navy shirt fits perfectly', 'fit_feedback', 'good', 'a'], ['the navy shirt is a bit small', 'fit_feedback', 'tight', 'a'], ['the navy shirt is size M', 'set_size', 'M', ''], ['will the navy shirt fit me', 'check_fit', '', 'a'], ['the navy shirt is clean', 'set_status', 'available', 'a']] as const) {
  const a = clean(parseBasic(said, pieces, '2026-12-04'), pieces).actions[0];
  check(said, a?.type === type && (type === 'set_size' ? a.text === target : !target || a.target === target) && (!id || a.itemIds?.[0] === id), a);
}

const server = await boot();
try {
  const g = newGuest();
  await call('PATCH', '/api/user/me', g, { topSize: 'XL', shopsFor: 'menswear' });
  const one = (await call('POST', '/api/wardrobe', g, garment('Zara Shirt', 'Tops', { sizeLabel: 'M', brand: 'Zara' }))).body;
  const two = (await call('POST', '/api/wardrobe', g, garment('Zara Tee', 'Tops', { sizeLabel: 'L', brand: 'Zara' }))).body;
  const check1 = async (id: string) => (await call('POST', '/api/fit/check', g, { itemIds: [id] })).body.results[0];
  check('warned before feedback', (await check1(one.id)).status === 'warning');
  const tight = (await call('POST', '/api/fit/feedback', g, { itemId: one.id, feel: 'tight' })).body;
  check('tight remembered and learned', tight.fit.title === "It's tight on you" && /L\./.test(tight.learned), tight);
  check('lesson applies to another piece of the brand', (await check1(two.id)).status === 'fits');
  const good = (await call('POST', '/api/fit/feedback', g, { itemId: one.id, feel: 'good' })).body;
  check('a good fit overrides the guess', good.fit.status === 'fits' && (await call('GET', '/api/user/me', g)).body.brandSizes.zara.top === 'M', good);
  await call('POST', '/api/fit/feedback', g, { itemId: two.id, feel: 'loose' });
  check('a guess never overrides a proven size', (await call('GET', '/api/user/me', g)).body.brandSizes.zara.top === 'M');
  const resized = (await call('PATCH', `/api/wardrobe/${one.id}`, g, { sizeLabel: 'XXL' })).body;
  check('changing size clears old feedback', resized.fitFeedback === null, resized);
  const cleared = (await call('POST', '/api/fit/feedback', g, { itemId: two.id, feel: null })).body;
  check('feedback can be removed', cleared.fit.title !== "It's loose on you", cleared);
  check('bad feel refused', (await call('POST', '/api/fit/feedback', g, { itemId: two.id, feel: 'itchy' })).status === 400);
  check("not someone else's piece", (await call('POST', '/api/fit/feedback', newGuest(), { itemId: two.id, feel: 'good' })).status === 404);
} finally {
  server.stop();
}
done('feedback');
