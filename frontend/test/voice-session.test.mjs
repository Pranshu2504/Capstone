// The assistant's listening behaviour, with a fake microphone and clock, and
// the browser speech layer against a fake engine. Run: node test/voice-session.test.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = async (file) => {
  const out = await esbuild.build({ entryPoints: [path.join(root, file)], bundle: true, format: 'esm', write: false });
  return import('data:text/javascript,' + encodeURIComponent(out.outputFiles[0].text + `\n//${Math.random()}`));
};
let passed = 0, failed = 0;
const is = (name, ok, detail) => (ok ? passed++ : (failed++, console.log('FAIL', name, detail ?? '')));
const tick = () => new Promise((r) => setImmediate(r));

const { VoiceSession } = await load('src/lib/voice/session.ts');
function world(answer = async () => ({})) {
  let time = 0, id = 0;
  const timers = new Map();
  const w = { recs: [], asked: [], phases: [], heard: [], wakes: 0, problems: [], interrupts: 0 };
  w.session = new VoiceSession({
    create: () => {
      const rec = { on: null, stopped: false, start(h) { this.on = h; }, stop() { this.stopped = true; } };
      w.recs.push(rec);
      return rec;
    },
    handle: (t) => { w.asked.push(t); return answer(t, w); },
    interrupt: () => { w.interrupts++; w.release?.(); },
    onPhase: (p) => w.phases.push(p), onHeard: (t) => w.heard.push(t), onWake: () => w.wakes++, onProblem: (m, fatal) => w.problems.push([m, fatal]),
    setTimer: (fn, ms) => { timers.set(++id, [time + ms, fn]); return id; }, clearTimer: (i) => timers.delete(i), now: () => time,
  });
  w.pass = (ms) => { const end = time + ms; for (;;) { const next = [...timers].filter(([, [at]]) => at <= end).sort((a, b) => a[1][0] - b[1][0])[0]; if (!next) break; timers.delete(next[0]); time = next[1][0]; next[1][1](); } time = end; };
  w.rec = () => w.recs.at(-1);
  w.live = () => w.recs.filter((r) => !r.stopped && r.on).length;
  w.phase = () => w.phases.at(-1);
  return w;
}

let w = world();
w.session.setHandsFree(true);
is('hands-free waits for its name', w.phase() === 'waiting' && w.live() === 1);
w.rec().on.onText('what should I wear today', true); await tick();
is('ignores talk not addressed to it', w.asked.length === 0);
w.rec().on.onText('hey zora', false);
w.rec().on.onText('hey zora show', false);
is('chimes once as soon as it hears its name', w.wakes === 1 && w.heard.at(-1) === 'show');
w.rec().on.onText('Hey Zora, show my closet.', true); await tick();
is('name and request in one breath', w.asked.at(-1) === 'show my closet.', w.asked);
is('back to waiting', w.phase() === 'waiting');
w.rec().on.onText('hey zora', true);
is('name alone: now listening', w.phase() === 'listening' && w.asked.length === 1);
w.rec().on.onText('suggest an outfit', true); await tick();
is('next sentence is the request', w.asked.at(-1) === 'suggest an outfit');
w.rec().on.onText('hey zora', true); w.pass(8100);
is('gives up after silence', w.phase() === 'waiting');
w.rec().on.onText('suggest an outfit', true); await tick();
is('then needs its name again', w.asked.length === 2);

w = world();
w.session.listen();
is('mic button listens', w.phase() === 'listening' && w.live() === 1);
w.rec().on.onText('open my', false);
is('live caption', w.heard.at(-1) === 'open my');
w.rec().on.onText('open my closet', true); await tick();
is('one request then off', w.asked[0] === 'open my closet' && w.phase() === 'idle' && w.live() === 0);

w = world(async (t) => ({ followUp: t === 'delete it' }));
w.session.listen(); w.rec().on.onText('delete it', true); await tick();
is('a question back keeps listening', w.phase() === 'listening' && w.live() === 1);
w.rec().on.onText('yes', true); await tick();
is('answer needs no name', w.asked.at(-1) === 'yes' && w.phase() === 'idle');

// Never hears itself; the mic button cuts in; typed requests queue.
w = world((t, w) => new Promise((r) => { w.release = () => r({}); }));
w.session.setHandsFree(true);
w.rec().on.onText('hey zora tell me something long', true); await tick();
const old = w.recs.at(-1);
is('microphone closed while busy', w.phase() === 'thinking' && w.live() === 0);
old.on.onText('hey zora delete everything', true); await tick();
is('late words from the closed mic ignored', w.asked.length === 1);
w.session.listen(); await tick();
is('tap interrupts and listens', w.interrupts === 1 && w.phase() === 'listening' && w.live() === 1, w.phases);
w.rec().on.onText('first', true); await tick();
void w.session.submit('second'); await tick(); await tick();
is('request made while busy runs next', w.asked.join() === 'tell me something long,first,second', w.asked);

// Stopping: at once, and nothing carries on afterwards.
{
  let stoppedNow, finishIt;
  const s = world((t, w) => new Promise((r) => { finishIt = () => r({ followUp: true }); }));
  const original = s.session.d.handle;
  s.session.d.handle = (t, stopped) => { stoppedNow = stopped; return original(t, stopped); };
  s.session.listen(); s.rec().on.onText('tell me something long', true); await tick();
  s.session.cancel();
  is('stop is immediate', s.phase() === 'idle' && s.interrupts === 1 && s.live() === 0, s.phases);
  is('the running request is told', stoppedNow() === true);
  finishIt(); await tick();
  is('its follow-up does not reopen the mic', s.phase() === 'idle' && s.live() === 0, s.phases);
  s.session.listen(); s.rec().on.onText('again', true); await tick();
  is('a new request works after stopping', s.asked.at(-1) === 'again' && stoppedNow() === false);
  s.session.cancel(); s.session.listen();
  const finishOld = finishIt;
  finishOld(); await tick();
  is('a late reply does not disturb new listening', s.phase() === 'listening' && s.live() === 1, s.phases);
}

// Engines end by themselves.
w = world();
w.session.setHandsFree(true);
w.rec().on.onEnd(); w.pass(300);
is('restarts after a pause', w.recs.length === 2 && w.live() >= 1);
for (let i = 0; i < 6; i++) { w.rec().on.onEnd(); w.pass(300); }
const before = w.recs.length; w.rec().on.onEnd(); w.pass(500);
is('slows down if it keeps ending', w.recs.length === before, [before, w.recs.length]);
w.pass(3000);
is('but carries on', w.recs.length === before + 1);

w = world(); w.session.setHandsFree(true);
w.rec().on.onError('no-speech');
is('silence is not an error', w.problems.length === 0);
w.rec().on.onError('network'); w.rec().on.onError('network');
is('network trouble mentioned once', w.problems.length === 1 && !w.problems[0][1]);
w.rec().on.onError('not-allowed'); w.pass(10_000);
is('refused microphone switches off', w.problems.at(-1)[1] === true && w.phase() === 'idle' && !w.session.handsFree && w.live() === 0);

w = world(); w.session.setHandsFree(true); w.session.suspend();
is('background: mic released', w.live() === 0);
w.session.resume();
is('foreground: waiting again', w.phase() === 'waiting' && w.live() === 1);
w.session.listen(); w.session.cancel();
is('cancel returns to waiting', w.phase() === 'waiting' && w.live() === 1);
w.session.setHandsFree(false); w.pass(20_000);
is('off means off', w.phase() === 'idle' && w.live() === 0);

w = world(async () => { throw new Error('server down'); });
w.session.setHandsFree(true); w.rec().on.onText('hey zora hello', true); await tick(); await tick();
is('a failed request keeps hands-free alive', w.problems.at(-1)[0] === 'server down' && w.phase() === 'waiting');

// The free browser engine, against a fake of the browser's API.
let engine;
const spoken = [];
class Fake { start() { engine = this; } abort() { this.aborted = true; } }
globalThis.window = { webkitSpeechRecognition: Fake, speechSynthesis: { cancel() {}, getVoices: () => [{ lang: 'en-US', name: 'Alex' }, { lang: 'en_IN', name: 'Veena' }], speak: (u) => { spoken.push(u); setImmediate(() => u.onend?.()); } } };
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Mozilla/5.0 (Linux; Android 14)' }, configurable: true });
globalThis.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
const speech = await load('src/lib/voice/speech.web.ts');
is('free engine detected', speech.freeSpeechSupported);
const got = [];
const rec = speech.createRecognizer();
rec.start({ onText: (t, f) => got.push([t, f]), onEnd: () => got.push('end'), onError: (c) => got.push(c) });
is('Indian English, phrase mode on Android', engine.lang === 'en-IN' && engine.continuous === false && engine.interimResults);
const result = (isFinal, ...options) => Object.assign(options.map((transcript) => ({ transcript })), { isFinal });
engine.onresult({ resultIndex: 0, results: [result(true, 'hey sir a show my closet', 'hey zora show my closet')] });
is('prefers the reading with its name', got[0][0] === 'hey zora show my closet' && got[0][1] === true, got);
engine.onerror({ error: 'network' }); engine.onend();
is('errors and end passed on', got[1] === 'network' && got[2] === 'end');
rec.stop();
is('stop silences the engine', engine.aborted && engine.onresult === null);
await speech.say('First part. Second part!', 'en-IN');
is('speaks sentence by sentence in an Indian voice', spoken.length === 2 && spoken[0].voice.name === 'Veena', spoken.map((u) => u.text));

console.log(`voice session: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
