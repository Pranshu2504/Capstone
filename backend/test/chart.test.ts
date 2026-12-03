import { parseChart, rowFor } from '../src/fit/chart.js';
import { assessFit } from '../src/fit/fit.js';
import { boot, call, check, claude, done, garment, newGuest } from './harness.js';

const get = (t: string, size: string) => { const c = parseChart(t); return c && rowFor(c, size); };
const table = 'Size\tChest (in)\tWaist (in)\tLength\nS\t38\t32\t27\nM\t40\t34\t28\nL\t42\t36\t29\nXL\t44\t38\t30';
check('tab table', get(table, 'L')?.chest === 42 && get(table, 'L')?.waist === 36, parseChart(table));
check('"Large" finds L', get(table, 'Large')?.chest === 42);
check('space table with ranges', get('SIZE   CHEST   SHOULDER\nS 36-38 17\nM 38-40 18', 'M')?.chest === 39);
check('pipe table, bust', get('| Size | Bust | Waist |\n| XS | 32 | 26 |\n| S | 34 | 28 |', 'S')?.chest === 34);
const cm = 'Size Chest Waist\nS 96 81\nM 102 86\nL 107 91';
check('centimetres detected', Math.abs((get(cm, 'M')?.chest ?? 0) - 40.2) < 0.2, parseChart(cm));
check('across the top', get('Size S M L XL\nChest 38 40 42 44\nWaist 30 32 34 36', 'XL')?.waist === 36);
check('spelled out', get('S - chest 38, waist 32\nM - chest 40, waist 34', 'M')?.waist === 34);
check('numbered sizes', get('Size Waist Length\n30 30.5 40\n32 32.5 41', '32')?.waist === 32.5);
check('garment basis noticed', parseChart('Garment Measurements (inches)\nSize Chest\nS 40\nM 42')?.basis === 'garment');
check('to-fit is body', parseChart('To fit body measurements\nSize Chest\nS 38\nM 40')?.basis === 'body');
for (const junk of ['', 'hello there', 'Size Chest\nS 38', 'Size Length\nS 27\nM 28', 'Size Chest\nS abc\nM def', 'Size Chest\nS 5\nM 900']) check('refused: ' + junk.slice(0, 20), parseChart(junk) === null, parseChart(junk));

const chart = parseChart(table)!;
const me = { chestCm: 112, waistCm: 96, shopsFor: 'menswear' };
const f = (size: string | null, body: object = me, c: object = chart) => assessFit(body, { name: 'Shirt', category: 'Tops', sizeLabel: size, sizeChart: c });
check('M too small by chart, suggests XL', f('M').verdict === 'too_small' && /XL suits you best/.test(f('M').message), f('M'));
check('XL fits by chart', f('XL').status === 'fits' && f('XL').confidence === 'high', f('XL'));
check('no size: chart names one', f(null).status === 'need_size' && /XL suits you best/.test(f(null).message), f(null));
check('size missing from chart', /isn't on the chart/.test(f('3XL').title), f('3XL'));
check('from stated size when no tape measure', f('M', { topSize: 'XL', shopsFor: 'menswear' }).confidence === 'medium');
check('nothing known about wearer', f('M', {}).status === 'need_profile');
check('nothing on chart fits', /No size on this chart/.test(f('S', { chestCm: 150 }).message), f('S', { chestCm: 150 }));
const garmentChart = { basis: 'garment', rows: [{ size: 'M', chest: 42 }, { size: 'L', chest: 44 }, { size: 'XL', chest: 48 }] };
check('garment chart allows room', f('XL', me, garmentChart).status === 'fits' && f('L', me, garmentChart).status === 'warning', [f('XL', me, garmentChart), f('L', me, garmentChart)]);
check('waist chart ignored without waist', assessFit(me, { name: 'Shirt', category: 'Tops', sizeLabel: 'M', sizeChart: { basis: 'body', rows: [{ size: 'M', waist: 30 }] } }).verdict === 'too_small');

claude.reply = () => ({ unit: 'cm', basis: 'body', rows: [{ size: 'S', chest: 96, waist: 0 }, { size: 'XL', chest: 112, waist: 0 }] });
const server = await boot();
try {
  const g = newGuest();
  await call('PATCH', '/api/user/me', g, { chestCm: 112, shopsFor: 'menswear' });
  const it = (await call('POST', '/api/wardrobe', g, garment('Shirt', 'Tops', { sizeLabel: 'S' }))).body;
  const r = await call('POST', '/api/fit/chart', g, { itemId: it.id, text: table });
  check('chart saved from text', r.status === 200 && r.body.chart.rows.length === 4 && /chart/.test(r.body.fit.message), r.body);
  check('later checks use it', /chart/.test((await call('POST', '/api/fit/check', g, { itemIds: [it.id] })).body.results[0].message));
  const form = new FormData();
  form.append('itemId', it.id);
  form.append('photos', new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }), 'c.jpg');
  const photo = await call('POST', '/api/fit/chart', g, form);
  check('chart read from screenshot', photo.status === 200 && Math.abs(photo.body.chart.rows[1].chest - 44.1) < 0.2, photo.body);
  check('junk text explained', (await call('POST', '/api/fit/chart', g, { itemId: it.id, text: 'nothing here' })).status === 422);
  check('junk leaves old chart', (await call('GET', `/api/wardrobe/${it.id}`, g)).body.sizeChart?.rows.length === 2);
  check('removable', (await call('POST', '/api/fit/chart', g, { itemId: it.id, remove: true })).body.chart === null);
  check("not someone else's", (await call('POST', '/api/fit/chart', newGuest(), { itemId: it.id, text: table })).status === 404);
} finally {
  server.stop();
}
done('chart');
