// "Can it do what I say?" Each sentence goes through the server's real command
// reader and then the app's real action code, with the app's data stubbed.
// Run: node test/voice-actions.test.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stubs = `
export const world = { log: [], nav: [], items: [
  { id: 'a', name: 'Navy Oxford Shirt', category: 'Tops', colorName: 'Navy', fabric: 'Cotton', image: 'https://x/a.jpg', timesWorn: 9, status: 'available' },
  { id: 'c', name: 'Dark Wash Jeans', category: 'Bottoms', colorName: 'Blue', fabric: 'Denim', image: 'https://x/c.jpg', timesWorn: 0, status: 'laundry' },
  { id: 'e', name: 'Camel Wool Coat', category: 'Outerwear', colorName: 'Camel', fabric: 'Wool', image: 'https://x/e.jpg', timesWorn: 2, status: 'available' } ] };
const log = (...a) => world.log.push(a);
const look = (id, headline, ids) => ({ id, headline, itemIds: ids, reasons: [], items: ids.map((i) => world.items.find((x) => x.id === i)) });
const mutation = (name, result) => () => ({ mutateAsync: async (a) => { log(name, a); return result?.(a); } });
export const useRef = (v) => ({ current: v });
export const fetchWardrobe = async () => world.items;
export const useAskZora = mutation('ask', () => ({ reply: 'Two looks.', looks: [look('l1', 'navy and denim', ['a', 'c']), look('l2', 'camel layers', ['e', 'a'])] }));
export const useWearLook = mutation('wear'), useSavePlannedDay = mutation('plan'), useDeletePlannedDay = mutation('dropPlan'), useDeleteWardrobeItem = mutation('delete');
export const useUpdateWardrobeItem = mutation('update'), useUpdateProfile = mutation('profile'), useWearItem = mutation('wore'), usePhotoBackground = mutation('background');
export const useLaundryDone = mutation('laundry', () => ({ returned: 1 })), useFitFeedback = mutation('feedback', () => ({ learned: null }));
export const useCreateShare = mutation('share', () => ({ path: '/look/abc' })), useOutfitFeedback = mutation('like');
export const mirror = { status: 'connected', screenOnline: true, send: async (c) => { log('send', c); return { image: 'data:x' }; }, pair: async (c) => log('pair', c), unpair: () => log('unpair') };
export const useMirror = () => mirror;
export const useTheme = () => ({ setTheme: (t) => log('theme', t) });
export const useAuth = () => ({ session: {}, signOut: async () => log('signOut') });
export const checkFit = async (ids) => ids.map((id) => ({ itemId: id, name: world.items.find((i) => i.id === id).name, status: 'fits', title: 'Should fit', message: 'ok' }));
export const withFitWarnings = async (garments) => ({ garments, warnings: [], unsized: [] });
export const api = {
  get: async (p) => p.startsWith('/api/outfits/today') ? { id: 'o1', headline: 'smart navy', itemDetails: [world.items[0], world.items[2]] }
    : p === '/api/calendar' ? { days: [{ date: '2099-01-01', label: 'conference' }] }
    : p === '/api/shares' ? [{ opinions: [{ name: 'Priya', verdict: 'love', comment: 'yes' }] }] : { publicKey: 'k' },
  put: async (p, b) => log('put', p, b), delete: async (p, b) => log('del', p, b),
};
export const API_BASE_URL = 'https://api.test';
export const fetchAmbient = async () => ({ temperature: 18, label: 'Clear', city: 'Patiala', high: 22, low: 9 });
export const remindersSupported = true, currentEndpoint = async () => 'e', subscribe = async () => ({ endpoint: 'e' }), unsubscribe = async () => log('unsubscribe'), timezone = () => 'Asia/Kolkata';
export const shareLink = async (u) => { log('shareLink', u); return ''; };
`;
const out = await esbuild.build({
  stdin: { contents: `export { useVoiceActions } from '@/components/voice/useVoiceActions'; export { parseBasic } from '../backend/src/voice/rules'; export { world, mirror } from 'stubs';`, resolveDir: root, loader: 'ts' },
  bundle: true, format: 'esm', write: false, absWorkingDir: root,
  plugins: [{ name: 'stubs', setup(b) {
    b.onResolve({ filter: /^(stubs|react|@\/api\/hooks|@\/api\/client|@\/context\/.*|@\/lib\/fit\/api|@\/lib\/ambient|@\/lib\/reminders|@\/lib\/shareLink|@\/config\/api)$/ }, () => ({ path: 'stubs', namespace: 's' }));
    b.onResolve({ filter: /^@\// }, (a) => ({ path: path.join(root, 'src', a.path.slice(2) + '.ts') }));
    b.onLoad({ filter: /.*/, namespace: 's' }, () => ({ contents: stubs, loader: 'js' }));
  } }],
});
const { useVoiceActions, parseBasic, world, mirror } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));

let passed = 0, failed = 0, last = [];
const run = useVoiceActions({ navigate: (n, p) => world.nav.push([n, p]), openLink: (u) => world.log.push(['link', u]), pickPhoto: () => world.log.push(['pick']), goBack: () => world.log.push(['back']) });
async function ask(said) {
  world.log.length = 0; world.nav.length = 0;
  const command = parseBasic(said, world.items, '2026-12-04', { lastItemIds: last });
  const outcomes = [];
  for (const action of command.actions) {
    const o = await run(action);
    if (o.items?.length) last = o.items;
    outcomes.push(o);
  }
  return { command, outcomes, said: outcomes.map((o) => o.say).filter(Boolean).join(' ') || command.reply, did: world.log.map((l) => l[0]), nav: world.nav.map((n) => n[0]) };
}
async function can(sentence, proof) {
  try {
    const r = await ask(sentence);
    const ok = r.command.actions.length > 0 && !/can't do that yet/.test(r.said) && proof(r);
    ok ? passed++ : (failed++, console.log('FAIL', sentence, '->', r.said, JSON.stringify(world.log).slice(0, 200)));
  } catch (err) {
    failed++; console.log('FAIL', sentence, err.message);
  }
}
const did = (name) => (r) => r.did.includes(name);
const says = (re) => (r) => re.test(r.said);
const sent = (action) => () => world.log.some((l) => l[0] === 'send' && l[1].action === action);
const goes = (name) => (r) => r.nav.includes(name);
const confirms = (r) => r.outcomes.some((o) => o.confirm) && !r.did.some((d) => ['delete', 'signOut', 'unpair', 'dropPlan'].includes(d));

await can('check out my closet', goes('Main'));
await can('suggest an outfit for dinner', (r) => did('ask')(r) && /navy and denim/.test(r.said));
await can('another one', says(/camel layers/));
await can('wear that', (r) => world.log.some((l) => l[0] === 'wear' && l[1].id === 'l2'));
await can('try that look', sent('tryon.outfit'));
await can('try on the camel coat', sent('tryon.garment'));
await can('take it off', sent('tryon.clear'));
await can("try on today's outfit", sent('tryon.outfit'));
await can('try on a red leather jacket', sent('tryon.prompt'));
await can('wake the mirror', sent('view'));
await can('take a snapshot', (r) => r.outcomes[0].image === 'data:x');
await can('keep this look', sent('compare.keep'));
await can('compare my looks', sent('compare.show'));
await can('connect the mirror four eight two nine one three', did('pair'));
await can('disconnect the mirror', confirms);
await can('open my profile', goes('Main'));
await can('open friends', goes('Friends'));
await can('show my calendar', goes('Plan'));
await can('go back', did('back'));
await can('switch to dark mode', did('theme'));
await can('add a new piece to my closet', (r) => r.outcomes[0].button);
await can('add this https://shop.example/p/1', did('link'));
await can('delete the camel coat', confirms);
await can('sign me out', confirms);
await can("cancel tomorrow's plan", confirms);
await can('plan a client meeting tomorrow', did('plan'));
await can('put the navy shirt in the laundry', (r) => world.log.some((l) => l[1]?.status === 'laundry'));
await can('laundry is done', did('laundry'));
await can("what's in the laundry", says(/Dark Wash Jeans/));
await can('the navy shirt is too tight', did('feedback'));
await can('the navy shirt is size M', (r) => world.log.some((l) => l[1]?.sizeLabel === 'M'));
await can('will it fit me', says(/Should fit/));
await can('i wore the camel coat today', did('wore'));
await can('rename the camel coat to winter coat', (r) => world.log.some((l) => l[1]?.name === 'Winter Coat'));
await can('change the colour of the camel coat to tan', (r) => world.log.some((l) => l[1]?.colorName === 'Tan'));
await can('the navy shirt is from zara', (r) => world.log.some((l) => l[1]?.brand === 'Zara'));
await can('remove the background from the camel coat', did('background'));
await can('my top size is xl', (r) => world.log.some((l) => l[1]?.topSize === 'XL'));
await can('set my height to 180 cm', (r) => world.log.some((l) => l[1]?.heightCm === 180));
await can('i prefer relaxed clothes', (r) => world.log.some((l) => l[1]?.fitPreference === 'relaxed'));
await can('what time is it', says(/It's \d/));
await can("what's the date", says(/Today is/));
await can("how's the weather", says(/18 degrees and clear in Patiala/));
await can("what's today's outfit", says(/smart navy/));
await can('what do i have planned this week', says(/conference/));
await can('which piece have i worn the most', says(/Navy Oxford Shirt, worn 9/));
await can('what have i never worn', says(/Dark Wash Jeans/));
await can('what did my friends say', says(/Priya loves it: yes/));
await can("i like today's outfit", did('like'));
await can('remind me every morning at 7:15', (r) => world.log.some((l) => l[0] === 'put' && l[2].time === '07:15'));
await can('turn off the morning reminder', did('unsubscribe'));
await can('ask my friends about the navy shirt', (r) => { r.outcomes[0].button.press(); return r.did.includes('share') && world.log.some((l) => l[0] === 'shareLink'); });
await can('turn on hey zora', (r) => /not available/.test(r.outcomes[0].say));
await can('say that again', (r) => r.outcomes[0].repeat);
await can('stop listening', (r) => r.outcomes[0].stop);
await can('open my closet and switch to light mode', (r) => r.nav.includes('Main') && r.did.includes('theme'));
await can('mera closet dikhao', goes('Main'));
mirror.status = 'unpaired'; mirror.screenOnline = false;
await can('try on the navy shirt', says(/isn't connected/));

console.log(`voice actions: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
