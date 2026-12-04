import { learnedSize } from '../src/fit/fit.js';
import { friendsVerdict } from '../src/routes/recommend.js';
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

check('more love than no is a like', friendsVerdict([{ verdict: 'love' }, { verdict: 'love' }, { verdict: 'no' }]) === true);
check('more no than love is a pass', friendsVerdict([{ verdict: 'no' }, { verdict: 'maybe' }]) === false);
check('a tie says nothing', friendsVerdict([{ verdict: 'love' }, { verdict: 'no' }]) === null && friendsVerdict([]) === null);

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

  // ── Outfit feedback loop ──────────────────────────────────────────────────
  const u = newGuest();
  const add = async (name: string, category: string) => (await call('POST', '/api/wardrobe', u, garment(name, category))).body.id as string;
  const [shirt, tee, jeans, chinos] = [await add('Oxford Shirt', 'Tops'), await add('Plain Tee', 'Tops'), await add('Blue Jeans', 'Bottoms'), await add('Beige Chinos', 'Bottoms')];
  const today = new Date().toISOString().slice(0, 10);
  const taste = async () => (await call('POST', '/api/recommend/feed', u, { date: today, count: 3 })).body.taste;
  const piece = async (id: string) => (await call('GET', '/api/wardrobe', u)).body.find((i: any) => i.id === id);

  const pass = await call('POST', '/api/recommend/react', u, { itemIds: [tee, chinos], liked: false, source: 'feed' });
  check('"Not for me" is recorded', pass.status === 201 && pass.body.liked === false, pass);
  check('and counts as a pass', (await taste()).passedLooks === 1);
  check("someone else's pieces are refused", (await call('POST', '/api/recommend/react', newGuest(), { itemIds: [tee], liked: true, source: 'tryon' })).status === 400);
  check('an unknown source is refused', (await call('POST', '/api/recommend/react', u, { itemIds: [tee], liked: true, source: 'magic' })).status === 400);

  const look = (itemIds: string[]) => ({ date: today, itemIds, headline: 'Test look' });
  const wore = await call('POST', '/api/recommend/wear', u, look([shirt, jeans]));
  check('"Wear this" saves the day outfit and counts as a like', wore.status === 201 && (await taste()).likedLooks === 1, wore.status);
  check('and marks the pieces worn', (await piece(shirt)).timesWorn === 1 && (await piece(jeans)).lastWorn);
  await call('POST', '/api/recommend/wear', u, look([shirt, chinos]));
  check('worn once a day, however often they choose', (await piece(shirt)).timesWorn === 1 && (await piece(chinos)).timesWorn === 1);
  const after = await taste();
  check('the replaced look keeps its like', after.likedLooks === 2 && after.passedLooks === 1, after);
  await call('POST', '/api/recommend/wear', u, look([tee, jeans]));
  check('choosing for today again still counts every like', (await taste()).likedLooks === 3);
  const later = await call('POST', '/api/recommend/wear', u, { ...look([tee, chinos]), date: '2027-06-01' });
  check('a look planned for a later day is a like but not worn', later.status === 201 && (await taste()).likedLooks === 4 && (await piece(chinos)).timesWorn === 1);
} finally {
  server.stop();
}
done('feedback');
