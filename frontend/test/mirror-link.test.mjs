// The mirror's link to the relay with a fake socket and clock, and the garment
// photo cache. Run: node test/mirror-link.test.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = async (file) => {
  const out = await esbuild.build({ entryPoints: [path.join(root, file)], bundle: true, format: 'esm', write: false, alias: { '@': path.join(root, 'src') } });
  return import('data:text/javascript,' + encodeURIComponent(out.outputFiles[0].text));
};
let passed = 0, failed = 0;
const is = (name, ok, detail) => (ok ? passed++ : (failed++, console.log('FAIL', name, detail ?? '')));

// A clock we move by hand.
let now = 0, ids = 0;
const timers = new Map();
Date.now = () => now;
globalThis.setTimeout = (fn, ms = 0) => (timers.set(++ids, { at: now + ms, fn }), ids);
globalThis.setInterval = (fn, ms) => (timers.set(++ids, { at: now + ms, fn, every: ms }), ids);
globalThis.clearTimeout = globalThis.clearInterval = (id) => timers.delete(id);
const pass = (ms) => {
  const end = now + ms;
  for (;;) {
    const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
    if (!next) break;
    const [id, t] = next;
    now = t.at;
    if (t.every) t.at += t.every;
    else timers.delete(id);
    t.fn();
  }
  now = end;
};

const sockets = [];
globalThis.WebSocket = class {
  static OPEN = 1;
  readyState = 0;
  sent = [];
  constructor() { sockets.push(this); }
  send(m) { this.sent.push(JSON.parse(m)); }
  close() { this.readyState = 3; }
  open() { this.readyState = 1; this.onopen?.(); }
  hear(m) { this.onmessage?.({ data: JSON.stringify(m) }); }
  drop(code = 1006) { this.readyState = 3; this.onclose?.({ code }); }
};
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
const listeners = {};
globalThis.addEventListener = (t, fn) => (listeners[t] = fn);
globalThis.removeEventListener = (t) => delete listeners[t];

const { ScreenRelay } = await load('src/screen/relay.ts');
const relay = new ScreenRelay('http://x', 'Mirror', () => {}, () => {});
const last = () => sockets.at(-1);
const welcome = () => { last().open(); last().hear({ type: 'welcome', code: '123456', screenId: 's' }); };
relay.start();
welcome();

for (let i = 0; i < 12; i++) { pass(10_000); last().hear({ type: 'pong' }); }
is('a quiet but answering line is kept', sockets.length === 1 && relay.info.status === 'online', sockets.length);

pass(40_000);
is('a silent line is given up and redialled', sockets.length >= 2 && sockets[0].readyState === 3, sockets.length);
welcome();

last().drop();
relay.reply('phone', 'r1', true);
pass(600);
is('redials within a second of a drop', last().readyState === 0);
welcome();
is('an answer given while offline is sent on return', last().sent.some((m) => m.reqId === 'r1'), last().sent);

for (let i = 0; i < 6; i++) { last().drop(); pass(5_000); }
is('never waits more than five seconds to redial', last().readyState === 0);

last().drop();
listeners.online();
is('redials at once when the network returns', last().readyState === 0);
welcome();

const before = sockets.length;
last().drop(4009);
pass(120_000);
is('does not fight a newer window for the link', sockets.length === before, sockets.length - before);
listeners.focus();
is('takes it back when this window is used', sockets.length === before + 1);
relay.stop();

const { fetchImage, photoKey } = await load('src/screen/providers/types.ts');
let asked = 0;
globalThis.fetch = async (url) => (asked++, String(url).includes('missing') ? new Response('', { status: 404 }) : new Response('picture'));
const signed = (t) => `https://p.supabase.co/storage/v1/object/sign/wardrobe/u/a.jpg?token=${t}`;
await fetchImage(signed('one'));
await fetchImage(signed('two'));
is('a re-signed link is the same photo', asked === 1, asked);
is('other query strings still tell photos apart', photoKey('https://x/img?id=1') !== photoKey('https://x/img?id=2'));
await fetchImage('https://x/missing.jpg');
await fetchImage('https://x/missing.jpg');
is('a failed download is tried again', asked === 3, asked);

console.log(`mirror link: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
