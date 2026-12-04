/** The page-scaling script in index.html, run against stand-ins for real devices. */
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const source = html.match(/<script id="zora-fit-phone">([\s\S]*?)<\/script>/)[1];

function run({ inner, screen, touch }) {
  const window = { innerWidth: inner, addEventListener: (_, f) => (window.resize = f) };
  const document = { documentElement: { style: {} } };
  new Function('window', 'document', 'navigator', 'screen', 'matchMedia', source)(
    window, document, { maxTouchPoints: touch ? 5 : 0 }, { width: screen[0], height: screen[1] }, () => ({ matches: touch }),
  );
  return { window, zoom: window.__zoraZoom };
}

let passed = 0;
let failed = 0;
const check = (name, ok) => (ok ? passed++ : (failed++, console.log('FAIL', name)));

check('a phone laid out as a desktop page is scaled up', Math.abs(run({ inner: 1236, screen: [412, 915], touch: true }).zoom - 3) < 0.01);
check('also at the 980px default', run({ inner: 980, screen: [390, 844], touch: true }).zoom > 2);
check('an ordinary phone is left alone', run({ inner: 412, screen: [412, 915], touch: true }).zoom === 1);
check('a phone on its side is left alone', run({ inner: 915, screen: [915, 412], touch: true }).zoom === 1);
check('a tablet is left alone', run({ inner: 820, screen: [820, 1180], touch: true }).zoom === 1);
check('a computer is left alone', run({ inner: 1440, screen: [1440, 900], touch: false }).zoom === 1);

const turned = run({ inner: 1236, screen: [412, 915], touch: true });
turned.window.innerWidth = 412;
turned.window.resize();
check('turning Desktop site off undoes it', turned.window.__zoraZoom === 1);

console.log(`fit phone: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
