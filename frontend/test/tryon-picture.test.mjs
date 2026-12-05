// What iKawn is asked to change, and the request for unbuffered video.
// Run: node test/tryon-picture.test.mjs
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

const { ikawnPrompt, slotFor } = await load('src/screen/prompts.ts');
const g = (name, category) => ({ name, category, imageUrl: 'x' });
const one = (name, category) => ikawnPrompt({ garment: g(name, category) }, true);
is('a top changes only the upper body', /only replace upper-body clothes/.test(one('Linen shirt', 'Tops')));
is('trousers change only the lower body', /only replace lower-body clothing/.test(one('Navy trousers', 'Bottoms')));
is('a jacket from the gallery is upper body', /upper-body/.test(one('Top (your photo)', 'Tops')));
is('a dress changes the clothing', /only replace clothing with/.test(one('Red dress', 'Dresses')));
is('a short-sleeve shirt is not shorts', /upper-body/.test(one('Short sleeve shirt', 'Tops')) && slotFor(g('Short sleeve shirt', 'Tops')) === 'top');
is('a dress shirt is a top', /upper-body/.test(one('Dress shirt', 'Tops')));
is('bootcut jeans are not boots', /lower-body/.test(one('Bootcut jeans', 'Bottoms')));
is('shoes leave the clothing alone', /Keep the character, clothing/.test(one('White sneakers', 'Shoes')));
is('an accessory leaves the clothing alone', /Keep clothing, face/.test(one('Baseball cap', 'Accessories')));
is('an unknown piece is not guessed at', /only replace clothing with/.test(one('Mystery', undefined)));
const both = ikawnPrompt({ garment: null, outfit: [g('Shirt', 'Tops'), g('Jeans', 'Bottoms')] }, true);
is('a shirt and jeans change the clothing', /only replace clothing with/.test(both), both);
is('every picture prompt forbids extras', [one('Shirt', 'Tops'), both].every((p) => p.endsWith('Add nothing else.')));
is('no description rides along with the photo', !/Linen|navy/i.test(ikawnPrompt({ garment: { ...g('Linen shirt', 'Tops'), colorName: 'Navy' } }, true)));

const { preferLiveVideo } = await load('src/screen/lowLatency.ts');
const video = { track: { kind: 'video' }, jitterBufferTarget: null };
const audio = { track: { kind: 'audio' }, jitterBufferTarget: null };
class Peer {
  getReceivers() { return [video, audio]; }
  async setRemoteDescription(d) { return d; }
}
preferLiveVideo({ RTCPeerConnection: Peer });
preferLiveVideo({ RTCPeerConnection: Peer });
is('the connection behaves as before', (await new Peer().setRemoteDescription('sdp')) === 'sdp');
is('video is asked for without delay', video.jitterBufferTarget === 0);
is('sound is left alone', audio.jitterBufferTarget === null);
preferLiveVideo({});
is('a browser without WebRTC is fine', true);

const { watchPeers, uplinkReport, h264Support } = await load('src/screen/uplink.ts');
class Link {
  setLocalDescription() { return Promise.resolve(); }
  async getStats() { return new Map([['c', { id: 'c', type: 'codec', mimeType: 'video/H264' }], ['o', { type: 'outbound-rtp', kind: 'video', codecId: 'c', framesEncoded: 0, packetsSent: 0 }]]); }
}
watchPeers({ RTCPeerConnection: Link });
is('nothing connected yet', (await uplinkReport()) === 'no video on any connection');
await new Link().setLocalDescription();
is('says what the camera is sending', (await uplinkReport()) === 'sent video/H264 frames=0 packets=0', await uplinkReport());
is('notices a browser without H.264', h264Support({ RTCRtpSender: { getCapabilities: () => ({ codecs: [{ mimeType: 'video/VP8' }] }) } }) === 'no' && h264Support({}) === 'unknown');

console.log(`try-on picture: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
