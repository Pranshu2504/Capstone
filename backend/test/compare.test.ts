import WebSocket from 'ws';
import { keep } from '../../frontend/src/screen/kept.js';
import { commandSchema } from '../src/mirror/protocol.js';
import { clean } from '../src/voice/intent.js';
import { parseBasic } from '../src/voice/rules.js';
import { BASE, boot, check, done } from './harness.js';

const k = (label: string, image = label) => ({ label, image });
check('keeps the latest two', keep(keep(keep([], k('a')), k('b')), k('c')).map((x) => x.label).join() === 'b,c');
check('same look refreshes', keep([k('a'), k('b')], k('a', 'new')).map((x) => x.image).join() === 'b,new');
for (const [said, target] of [['keep this look', 'keep'], ['compare my looks', 'show'], ['show them side by side', 'show'], ['close the comparison', 'hide']] as const) {
  const a = clean(parseBasic(said, [], '2026-12-04'), []).actions[0];
  check(said, a?.type === 'compare' && a.target === target, a);
}
check('wear this still saves today', clean(parseBasic('wear this', [], '2026-12-04'), []).actions[0]?.type === 'wear_today');
check('long label refused', !commandSchema.safeParse({ action: 'compare.keep', label: 'x'.repeat(81) }).success);

// Through the real relay: phone → server → mirror, and the state back.
const server = await boot();
const open = (hello: object) =>
  new Promise<{ ws: WebSocket; next: (type: string) => Promise<any> }>((resolve) => {
    const ws = new WebSocket(`${BASE.replace('http', 'ws')}/ws/mirror`);
    const got: any[] = [];
    const waiting: (() => void)[] = [];
    ws.on('message', (d) => {
      got.push(JSON.parse(String(d)));
      waiting.splice(0).forEach((f) => f());
    });
    const next = async (type: string) => {
      for (let i = 0; i < 50; i++) {
        const at = got.findIndex((m) => m.type === type);
        if (at >= 0) return got.splice(at, 1)[0];
        await new Promise<void>((r) => { waiting.push(r); setTimeout(r, 100); });
      }
      throw new Error(`no ${type}`);
    };
    ws.on('open', () => { ws.send(JSON.stringify(hello)); resolve({ ws, next }); });
  });
try {
  const screen = await open({ type: 'hello', role: 'screen', key: `k${'a'.repeat(40)}${Date.now()}`, epoch: 0 });
  const { code } = await screen.next('welcome');
  const phone = await open({ type: 'hello', role: 'controller', code });
  await phone.next('paired');
  for (const command of [{ action: 'compare.keep', label: 'blue' }, { action: 'compare.show' }, { action: 'compare.hide' }]) {
    phone.ws.send(JSON.stringify({ type: 'command', reqId: command.action, command }));
    const m = await screen.next('command');
    check(`${command.action} reaches the mirror`, m.command.action === command.action, m);
  }
  screen.ws.send(JSON.stringify({ type: 'state', state: { compare: { labels: ['blue', 'red'], showing: true } } }));
  check('kept looks reported back to the phone', (await phone.next('state')).state.compare.labels.length === 2);
  phone.ws.close();
  screen.ws.close();
} finally {
  server.stop();
}
done('compare');
