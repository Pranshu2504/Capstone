import http from 'node:http';
import { boot, call, check, done, newGuest } from './harness.js';

// Stand-in for Sarvam, recording what the real SDK sends.
const sent: { url: string; body: string }[] = [];
const sarvam = http.createServer((req, res) => {
  const parts: Buffer[] = [];
  req.on('data', (d) => parts.push(d));
  req.on('end', () => {
    const body = Buffer.concat(parts).toString('utf8');
    sent.push({ url: req.url!, body });
    res.writeHead(200, { 'content-type': 'application/json' });
    if (req.url === '/translate') return res.end(JSON.stringify({ request_id: 'r', translated_text: JSON.parse(body).target_language_code === 'hi-IN' ? 'ठीक है' : 'ਠੀਕ ਹੈ', source_language_code: 'en-IN' }));
    res.end(JSON.stringify(req.url === '/speech-to-text' ? { request_id: 'r', transcript: 'show my closet' } : { request_id: 'r', audios: ['UklGRg=='] }));
  });
});
await new Promise<void>((r) => sarvam.listen(4603, '127.0.0.1', r));

const server = await boot({ SARVAM_API_KEY: 'test', SARVAM_BASE_URL: 'http://127.0.0.1:4603' });
try {
  const g = newGuest();
  const en = await call('POST', '/api/voice/speak', g, { text: 'Okay.' });
  check('English needs no translation', en.status === 200 && en.body.text === 'Okay.' && !sent.some((s) => s.url === '/translate'), en.body);
  const hi = await call('POST', '/api/voice/speak', g, { text: 'Okay.', language: 'hi-IN' });
  const tts = JSON.parse(sent.filter((s) => s.url === '/text-to-speech').at(-1)!.body);
  check('Hindi: translated then spoken in Hindi', hi.body.text === 'ठीक है' && tts.language_code === 'hi-IN' && tts.text === 'ठीक है', [hi.body, tts]);
  const pa = await call('POST', '/api/voice/speak', g, { text: 'Okay.', language: 'pa-IN' });
  check('Punjabi', pa.body.text === 'ਠੀਕ ਹੈ', pa.body);
  const before = sent.filter((s) => s.url === '/translate').length;
  await call('POST', '/api/voice/speak', g, { text: 'Okay.', language: 'hi-IN' });
  check('repeat is not translated again', sent.filter((s) => s.url === '/translate').length === before);
  check('unknown language refused', (await call('POST', '/api/voice/speak', g, { text: 'hi', language: 'fr-FR' })).status === 400);
  const form = new FormData();
  const wav = Buffer.alloc(3000);
  wav.write('RIFF');
  form.append('audio', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'a.wav');
  check('listening works', (await call('POST', '/api/voice/listen', g, form)).body.transcript === 'show my closet');
  check('voice needs an identity', (await call('POST', '/api/voice/speak', {}, { text: 'hi' })).status === 401);
} finally {
  server.stop();
  sarvam.close();
}
done('voice');
