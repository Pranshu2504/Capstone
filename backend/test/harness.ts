/**
 * Boots the real server against a throwaway Postgres (TEST_DATABASE_URL), with
 * stand-ins for Claude and Supabase Auth, so API behaviour is tested without
 * keys or cost. Never point TEST_DATABASE_URL at real data.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import http from 'node:http';

const DB = process.env.TEST_DATABASE_URL ?? 'postgresql://zora@127.0.0.1:5544/zora';
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(DB)) throw new Error('TEST_DATABASE_URL must be a local database.');
const PORT = 4600;
export const BASE = `http://127.0.0.1:${PORT}`;

/** What the stand-in Claude answers next; tests set it. */
export const claude: { reply: (body: any) => unknown; calls: any[] } = { reply: () => ({}), calls: [] };

function serve(port: number, handler: (body: any, req: http.IncomingMessage) => [number, unknown]) {
  return new Promise<http.Server>((resolve) => {
    const server = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (d) => (raw += d));
      req.on('end', () => {
        const [status, body] = handler(raw ? JSON.parse(raw) : null, req);
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      });
    });
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

export async function boot(env: Record<string, string> = {}) {
  const mocks = [
    await serve(4601, (body) => {
      claude.calls.push(body);
      return [200, { id: 'msg', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify(claude.reply(body)) }] }];
    }),
    // Supabase Auth: the token "tok-<id>" is user <id>. Storage calls fail, so photos stay local.
    await serve(4602, (_body, req) => {
      const m = /^Bearer tok-([a-z0-9]+)$/.exec(req.headers.authorization ?? '');
      if (req.url?.startsWith('/auth/v1/user') && m) {
        return [200, { id: `sb-${m[1]}`, email: `${m[1]}@test.invalid`, email_confirmed_at: '2026-01-01T00:00:00Z', user_metadata: { name: `User ${m[1]}` } }];
      }
      return [400, { message: 'no' }];
    }),
  ];
  let log = '';
  const child: ChildProcess = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    env: {
      PATH: process.env.PATH, DATABASE_URL: DB, PORT: String(PORT), AUTO_SEED: 'false', KEEP_AWAKE: 'false',
      ANTHROPIC_API_KEY: 'sk-ant-test', ANTHROPIC_BASE_URL: 'http://127.0.0.1:4601',
      SUPABASE_URL: 'http://127.0.0.1:4602', SUPABASE_SERVICE_ROLE_KEY: 'test', ...env,
    },
  });
  child.stdout?.on('data', (d) => (log += d));
  child.stderr?.on('data', (d) => (log += d));
  for (let i = 0; ; i++) {
    if (await fetch(`${BASE}/health`).then((r) => r.ok).catch(() => false)) break;
    if (i > 100) throw new Error(`server did not start:\n${log.slice(-2000)}`);
    await new Promise((r) => setTimeout(r, 200));
  }
  return {
    log: () => log,
    stop: () => {
      child.kill();
      mocks.forEach((m) => m.close());
    },
  };
}

export const newGuest = () => ({ 'X-Guest-Key': randomBytes(32).toString('hex') });

export async function call(method: string, path: string, who: Record<string, string>, body?: unknown) {
  const form = body instanceof FormData;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { ...who, ...(body && !form ? { 'Content-Type': 'application/json' } : {}) },
    body: form ? body : body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, body: json };
}

let passed = 0;
let failed = 0;
export function check(name: string, ok: unknown, detail?: unknown) {
  if (ok) passed++;
  else {
    failed++;
    console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail).slice(0, 300));
  }
}
export function done(label: string) {
  console.log(`${label}: ${passed} passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
}

export const garment = (name: string, category: string, extra: Record<string, unknown> = {}) => ({
  name, category, color: '#112233', colorName: 'Navy', fabric: 'Cotton', ...extra,
});
