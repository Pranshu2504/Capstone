// The mirror's clock: internet time in the mirror's timezone, not the device's.
// Run: node test/mirror-clock.test.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = await esbuild.build({ entryPoints: [path.join(root, 'src/screen/clock.ts')], bundle: true, format: 'esm', write: false });
const { offsetFrom, setZone, dateAt, hourAt, now } = await import('data:text/javascript,' + encodeURIComponent(out.outputFiles[0].text));
let passed = 0, failed = 0;
const is = (name, ok, detail) => (ok ? passed++ : (failed++, console.log('FAIL', name, detail ?? '')));

// A device 2 h slow; the server answered halfway through a 200 ms round trip.
const real = Date.UTC(2026, 11, 5, 18, 45);
const device = real - 2 * 3_600_000;
is('offset corrects a slow device', offsetFrom(real, device - 100, device + 100) === 2 * 3_600_000);
is('offset is zero for a right clock', offsetFrom(real, real - 50, real + 50) === 0);

// 18:45 UTC is 00:15 the next day in India: the date and hour follow the mirror's zone.
const at = new Date(real);
setZone('Asia/Kolkata');
is('date in the mirror zone', dateAt(at) === '2026-12-06', dateAt(at));
is('hour in the mirror zone', hourAt(at) === 0, hourAt(at));
setZone('America/New_York');
is('another zone', dateAt(at) === '2026-12-05' && hourAt(at) === 13, [dateAt(at), hourAt(at)]);
setZone('Not/AZone');
is('an unknown zone is ignored', hourAt(at) === 13);
is('now is a date', now() instanceof Date && !Number.isNaN(now().getTime()));

console.log(`mirror clock: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
