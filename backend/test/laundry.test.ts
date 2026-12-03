import { clean } from '../src/voice/intent.js';
import { parseBasic } from '../src/voice/rules.js';
import { boot, call, check, claude, done, garment, newGuest } from './harness.js';

const pieces = [['a', 'Navy Oxford Shirt', 'Tops', 'Navy'], ['c', 'Dark Wash Jeans', 'Bottoms', 'Blue'], ['w', 'White Tee', 'Tops', 'White']].map(([id, name, category, colorName]) => ({ id, name, category, colorName, fabric: 'Cotton' }));
for (const [said, type, target, ids] of [
  ['put the navy shirt in the laundry', 'set_status', 'laundry', 'a'],
  ['send my dark wash jeans to the wash', 'set_status', 'laundry', 'c'],
  ['the white tee is dirty', 'set_status', 'laundry', 'w'],
  ['the navy shirt is clean', 'set_status', 'available', 'a'],
  ['the jeans are back from the laundry', 'set_status', 'available', 'c'],
  ['the navy shirt is at the tailor', 'set_status', 'away', 'a'],
  ['i lent the white tee to rahul', 'set_status', 'away', 'w'],
  ['laundry is done', 'laundry_done'],
  ['i finished my laundry', 'laundry_done'],
  ['try on the dark wash jeans', 'try_on', '', 'c'],
  ['will the navy shirt fit me', 'check_fit', '', 'a'],
] as const) {
  const r = clean(parseBasic(said, pieces, '2026-12-04'), pieces);
  const a = r.actions[0];
  check(said, a?.type === type && (!target || a.target === target) && (!ids || a.itemIds?.join() === ids), r);
}

claude.reply = () => ({ looks: [], shopping: [] });
const server = await boot();
try {
  const g = newGuest();
  const shirt = (await call('POST', '/api/wardrobe', g, garment('Navy Shirt', 'Tops'))).body;
  const jeans = (await call('POST', '/api/wardrobe', g, garment('Jeans', 'Bottoms'))).body;
  const tee = (await call('POST', '/api/wardrobe', g, garment('White Tee', 'Tops'))).body;
  check('new pieces are available', shirt.status === 'available');
  await call('PATCH', `/api/wardrobe/${shirt.id}`, g, { status: 'laundry' });
  await call('PATCH', `/api/wardrobe/${tee.id}`, g, { status: 'away' });
  check('bad status refused', (await call('PATCH', `/api/wardrobe/${jeans.id}`, g, { status: 'lost' })).status === 400);
  const feed = (await call('POST', '/api/recommend/feed', g, { date: '2026-12-04', count: 5 })).body;
  const used = feed.looks.flatMap((l: { itemIds: string[] }) => l.itemIds);
  check('unavailable pieces never suggested', !used.includes(shirt.id) && !used.includes(tee.id), used);
  check('closet still lists them', (await call('GET', '/api/wardrobe', g)).body.length === 3);
  const back = (await call('POST', '/api/wardrobe/laundry/done', g)).body;
  check('laundry done returns only the washing', back.returned === 1 && (await call('GET', `/api/wardrobe/${tee.id}`, g)).body.status === 'away', back);
  const after = (await call('POST', '/api/recommend/feed', g, { date: '2026-12-04', count: 5 })).body;
  check('washed shirt suggested again', after.looks.some((l: { itemIds: string[] }) => l.itemIds.includes(shirt.id)), after.looks);
  check("another guest's laundry untouched", (await call('POST', '/api/wardrobe/laundry/done', newGuest())).body.returned === 0);
} finally {
  server.stop();
}
done('laundry');
