// The real face library and the shipped models, loaded the way a browser without
// WebGL would, with the network stubbed. Run: node test/face-load.test.mjs
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let passed = 0, failed = 0;
const is = (name, ok, detail) => (ok ? passed++ : (failed++, console.log('FAIL', name, detail ?? '')));

const element = () => ({ getContext: () => null, addEventListener() {}, style: {} });
globalThis.window = globalThis;
globalThis.document = { createElement: element, body: {} };
const strays = [];
globalThis.fetch = async (url) => {
  const u = String(url);
  if (u.startsWith('/face-models/')) return new Response(await readFile(path.join(root, 'assets', u)));
  strays.push(u);
  return new Response('<html>', { status: 404 });
};
// The library reports engines it couldn't start; that is expected without a GPU.
const log = console.log;
console.warn = console.error = () => {};

const out = path.join(root, 'test', `.face-load-${process.pid}.mjs`);
const built = await esbuild.build({ entryPoints: [path.join(root, 'src/screen/focus/faceModel.ts')], bundle: true, format: 'esm', platform: 'browser', write: false, logLevel: 'silent' });
await writeFile(out, built.outputFiles[0].text);
try {
  console.log = () => {};
  const { loadLibrary } = await import(out);
  let faceapi, error;
  try { faceapi = await loadLibrary(); } catch (e) { error = e.message; }
  console.log = log;
  is('loads first time', Boolean(faceapi), error);
  if (faceapi) {
    is('falls back to cpu without webgl', faceapi.tf.getBackend() === 'cpu', faceapi.tf.getBackend());
    is('detector ready', faceapi.nets.tinyFaceDetector.isLoaded);
    is('landmarks ready', faceapi.nets.faceLandmark68Net.isLoaded);
    is('recognition ready', faceapi.nets.faceRecognitionNet.isLoaded);
    is('second call reuses it', (await loadLibrary()) === faceapi);
    is('never asks for wasm files', !strays.some((u) => u.includes('.wasm')), strays);
  }
} finally {
  console.log = log;
  await rm(out, { force: true });
}
console.log(`face loading: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
