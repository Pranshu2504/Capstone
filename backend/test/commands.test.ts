// The built-in command reader, across every feature: new patterns must not steal old ones.
import { clean } from '../src/voice/intent.js';
import { parseBasic } from '../src/voice/rules.js';
import { check, done } from './harness.js';

const P = [['a', 'Navy Oxford Shirt', 'Tops', 'Navy', 'Cotton'], ['b', 'White T-Shirt', 'Tops', 'White', 'Cotton'], ['c', 'Dark Wash Jeans', 'Bottoms', 'Blue', 'Denim'], ['d', 'Black Trousers', 'Bottoms', 'Black', 'Wool'], ['e', 'Camel Wool Coat', 'Outerwear', 'Camel', 'Wool'], ['f', 'Red Silk Saree', 'Dresses', 'Red', 'Silk'], ['g', 'Blue Linen Shirt', 'Tops', 'Blue', 'Linen']].map(([id, name, category, colorName, fabric]) => ({ id, name, category, colorName, fabric }));
const cases: [string, string, Partial<{ target: string; text: string; ids: string; date: string }>?][] = [
  ['check out my closet', 'closet_show'], ['open my wardrobe', 'closet_show'], ['show me my blue shirts', 'closet_show', { text: 'blue shirt' }], ['show my tops', 'closet_show', { target: 'tops' }],
  ['suggest me clothes', 'suggest'], ['what should I wear to a wedding tonight', 'suggest'], ['recommend an outfit for office', 'suggest'], ['what should I buy', 'suggest'],
  ['try on the navy shirt', 'try_on', { ids: 'a' }], ['try on my white t-shirt', 'try_on', { ids: 'b' }], ['try on the camel coat on the mirror', 'try_on', { ids: 'e' }], ['try on the red saree', 'try_on', { ids: 'f' }], ['try on the navy shirt and black trousers', 'try_on', { ids: 'a,d' }], ['put the dark wash jeans on the mirror', 'try_on', { ids: 'c' }],
  ['connect the mirror', 'mirror_connect', { text: '' }], ['connect to the mirror 482913', 'mirror_connect', { text: '482913' }], ['pair with the screen code 48 29 13', 'mirror_connect', { text: '482913' }], ['482 913', 'mirror_connect', { text: '482913' }], ['disconnect the mirror', 'mirror_disconnect'],
  ['wake the mirror', 'mirror_view', { target: 'on' }], ['turn off the mirror', 'mirror_view', { target: 'off' }], ['take it off', 'mirror_clear'], ['take a snapshot', 'mirror_snapshot'],
  ['switch to dark mode', 'theme', { target: 'dark' }], ['light theme please', 'theme', { target: 'light' }], ['sign me out', 'sign_out'], ['stop listening', 'stop_listening'],
  ['delete the camel coat', 'delete_item', { ids: 'e' }], ['add a new piece to my closet', 'add_clothes', { target: 'camera' }], ['add clothes from a link', 'add_clothes', { target: 'link' }], ['add this https://example.com/p/1', 'add_clothes', { target: 'link', text: 'https://example.com/p/1' }], ['upload a photo to my closet', 'add_clothes', { target: 'gallery' }],
  ['plan a client meeting tomorrow', 'plan_day', { date: '2026-12-05', text: 'client meeting' }], ['schedule dinner on monday', 'plan_day', { date: '2026-12-07', text: 'dinner' }],
  ['open my profile', 'navigate', { target: 'me' }], ['go to home', 'navigate', { target: 'home' }], ['show my calendar', 'navigate', { target: 'plan' }], ['open friends', 'navigate', { target: 'friends' }], ['open the mirror', 'navigate', { target: 'mirror' }],
  ['pick an outfit for today', 'wear_today'],
  ['put the navy shirt in the laundry', 'set_status'], ['the navy shirt is clean', 'set_status'], ['laundry is done', 'laundry_done'],
  ['the navy shirt is too tight', 'fit_feedback'], ['will the navy shirt fit me', 'check_fit'], ['the navy shirt is size M', 'set_size'],
  ['compare my looks', 'compare'], ['keep this look', 'compare'],
  ['try on the shirt', 'none'], ['try on the purple tuxedo', 'none'], ['how many shirts do I have', 'none'], ['order me a pizza', 'none'], ['what can you do', 'none'],
];
for (const [said, want, x = {}] of cases) {
  const r = clean(parseBasic(said, P, '2026-12-04'), P);
  const a = r.actions[0];
  check(said, (a?.type ?? 'none') === want && (x.target === undefined || a?.target === x.target) && (x.text === undefined || a?.text === x.text) && (x.ids === undefined || a?.itemIds?.join() === x.ids) && (x.date === undefined || a?.date === x.date), r);
}
const evil = clean({ reply: 'done', actions: [{ type: 'delete_item', itemIds: ['zzz'] }, { type: 'format_disk' as never }] }, P);
check('invented ids and actions dropped', evil.actions.length === 0);
done('commands');
