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
// Newer abilities.
const more: [string, string, Partial<{ target: string; text: string; ids: string; date: string }>?][] = [
  ['go back', 'go_back'], ['say that again', 'repeat'], ['turn on hey zora', 'hands_free', { target: 'on' }], ['stop always listening', 'hands_free', { target: 'off' }],
  ['what time is it', 'tell', { target: 'time' }], ["what's the date", 'tell', { target: 'date' }], ["how's the weather", 'tell', { target: 'weather' }], ["what's today's outfit", 'tell', { target: 'today' }], ['what do i have planned this week', 'tell', { target: 'plans' }], ["what's in the laundry", 'tell', { target: 'laundry' }], ['which piece have i worn the most', 'tell', { target: 'most_worn' }], ['what have i never worn', 'tell', { target: 'never_worn' }], ['what did my friends say', 'tell', { target: 'replies' }],
  ['show me another one', 'next_look'], ['something else', 'next_look'], ['wear that', 'wear_suggested'], ["i'll wear it", 'wear_suggested'], ['try that look', 'try_suggested'], ["try on today's outfit", 'try_today'], ["i like today's outfit", 'like_today', { target: 'like' }], ["i don't like it", 'like_today', { target: 'dislike' }],
  ['remind me every morning at 7:15', 'reminder', { target: 'on', text: '07:15' }], ['set the morning reminder at 8 pm', 'reminder', { target: 'on', text: '20:00' }], ['turn off the morning reminder', 'reminder', { target: 'off' }],
  ["cancel tomorrow's plan", 'delete_plan', { date: '2026-12-05' }],
  ['my top size is xl', 'set_profile', { target: 'topSize', text: 'XL' }], ['set my height to 180 cm', 'set_profile', { target: 'heightCm', text: '180' }], ['my city is Patiala', 'set_profile', { target: 'city', text: 'Patiala' }], ['i like relaxed clothes', 'set_profile', { target: 'fitPreference', text: 'relaxed' }],
  ['rename the camel coat to winter coat', 'edit_item', { target: 'name', text: 'winter coat', ids: 'e' }], ['change the colour of the camel coat to tan', 'edit_item', { target: 'colour', text: 'tan', ids: 'e' }], ['the navy shirt is from zara', 'edit_item', { target: 'brand', text: 'zara', ids: 'a' }],
  ['i wore the navy shirt today', 'mark_worn', { ids: 'a' }], ['ask my friends about the navy shirt and black trousers', 'share_look', { ids: 'a,d' }], ['remove the background from the camel coat', 'photo_background', { target: 'clean', ids: 'e' }],
  ['try on a red leather jacket', 'mirror_prompt', { text: 'red leather jacket' }],
  // Spoken numbers and Hinglish.
  ['connect the mirror four eight two nine one three', 'mirror_connect', { text: '482913' }], ['connect mirror double four two nine one three', 'mirror_connect', { text: '442913' }],
  ['mera closet dikhao', 'closet_show'], ['mirror connect karo', 'mirror_connect'], ['aaj kya pehnu', 'suggest'], ['navy shirt try karo', 'try_on', { ids: 'a' }],
  ['can you please open my profile', 'navigate', { target: 'me' }],
];
for (const [said, want, x = {}] of more) {
  const r = clean(parseBasic(said, P, '2026-12-04'), P);
  const a = r.actions[0];
  check(said, a?.type === want && (x.target === undefined || a?.target === x.target) && (x.text === undefined || a?.text === x.text) && (x.ids === undefined || a?.itemIds?.join() === x.ids) && (x.date === undefined || a?.date === x.date), r);
}
// "It" and several requests at once.
const it = (said: string) => clean(parseBasic(said, P, '2026-12-04', { lastItemIds: ['e'] }), P);
for (const [said, type] of [['try it on', 'try_on'], ['put it in the laundry', 'set_status'], ['will that fit me', 'check_fit'], ['delete it', 'delete_item'], ['it is too tight', 'fit_feedback']]) {
  check(said + ' uses the last piece', it(said).actions[0]?.type === type && it(said).actions[0].itemIds?.[0] === 'e', it(said));
}
check('"it" with nothing before asks', clean(parseBasic('try it on', P, '2026-12-04'), P).actions.length === 0);
const two = clean(parseBasic('open my closet and switch to dark mode', P, '2026-12-04'), P).actions.map((a) => a.type).join();
check('two requests in one sentence', two === 'closet_show,theme', two);
const chain = clean(parseBasic('try on the camel coat and then take a snapshot', P, '2026-12-04'), P).actions.map((a) => a.type).join();
check('then', chain === 'try_on,mirror_snapshot', chain);
const follow = clean(parseBasic('try on the navy shirt then put it in the laundry', P, '2026-12-04'), P).actions;
check('"it" inside one sentence', follow[1]?.itemIds?.[0] === 'a', follow);
check('two pieces stay one try-on', clean(parseBasic('try on the navy shirt and black trousers', P, '2026-12-04'), P).actions.length === 1);
check('nonsense is marked unsure', parseBasic('order me a pizza', P, '2026-12-04').unsure === true);
check('understood commands are not', !parseBasic('open my closet', P, '2026-12-04').unsure);

const evil = clean({ reply: 'done', actions: [{ type: 'delete_item', itemIds: ['zzz'] }, { type: 'format_disk' as never }] }, P);
check('invented ids and actions dropped', evil.actions.length === 0);
done('commands');
