/**
 * WebSocket relay between phones (controllers) and mirror displays (screens).
 *
 * Mounted on the same HTTP server as the REST API at /ws/mirror, so Render
 * needs no extra service or port. All state is in memory: a screen that
 * reconnects re-announces itself, and phones re-attach with their token.
 * Run a single instance — two instances would each see half the sockets.
 */
import type { IncomingMessage, Server } from 'node:http';
import { randomUUID } from 'node:crypto';

import { WebSocket, WebSocketServer, type RawData } from 'ws';

import {
  controlToken,
  pairingCode,
  screenIdFromKey,
  verifyControlToken,
} from './identity.js';
import {
  CloseCode,
  controllerMessageSchema,
  helloSchema,
  screenMessageSchema,
} from './protocol.js';

export const MIRROR_WS_PATH = '/ws/mirror';

/** Snapshots and phone photos (up to four for an outfit) travel as data URIs. */
const MAX_PAYLOAD = 16 * 1024 * 1024;
const HELLO_TIMEOUT_MS = 10_000;
const HEARTBEAT_MS = 30_000;
/** Unanswered pings before a socket is given up on: one lost on weak Wi-Fi is normal. */
const MISSED_PINGS = 2;
/** A screen that drops and returns within this was never "offline" to its phones. */
const SCREEN_GRACE_MS = 8_000;
const HELD_COMMANDS = 10;
/** Wrong-code guesses allowed per socket before it is closed. */
const MAX_CODE_ATTEMPTS = 5;

interface Screen {
  ws: WebSocket;
  screenId: string;
  code: string;
  epoch: number;
  name: string;
  /** Last state the screen published; replayed to phones as they attach. */
  state: Record<string, unknown> | null;
}

interface Controller {
  ws: WebSocket;
  id: string;
  name: string;
  screenId: string;
  epoch: number;
}

const screens = new Map<string, Screen>();
const screenIdByCode = new Map<string, string>();
/** Phones may be attached while their screen is offline, so keyed separately. */
const controllers = new Map<string, Set<Controller>>();

const missed = new WeakMap<WebSocket, number>();

/** Screens that just dropped, with what their phones asked for meanwhile. */
interface Away {
  timer: ReturnType<typeof setTimeout>;
  held: { phone: WebSocket; reqId: string; command: unknown }[];
}
const away = new Map<string, Away>();

function send(ws: WebSocket, msg: unknown): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function parse(raw: RawData): unknown {
  try {
    return JSON.parse(raw.toString());
  } catch {
    return undefined;
  }
}

function controllersOf(screenId: string): Set<Controller> {
  let set = controllers.get(screenId);
  if (!set) {
    set = new Set();
    controllers.set(screenId, set);
  }
  return set;
}

function broadcastToControllers(screenId: string, msg: unknown): void {
  for (const c of controllers.get(screenId) ?? []) send(c.ws, msg);
}

function announceControllers(screenId: string): void {
  const screen = screens.get(screenId);
  if (!screen) return;
  const list = [...(controllers.get(screenId) ?? [])].map((c) => ({ id: c.id, name: c.name }));
  send(screen.ws, { type: 'controllers', controllers: list });
}

/** Phones paired under an older epoch lose access the moment the screen moves on. */
function evictStaleControllers(screen: Screen): void {
  for (const c of [...(controllers.get(screen.screenId) ?? [])]) {
    if (c.epoch !== screen.epoch) {
      send(c.ws, {
        type: 'error',
        code: 'pairing_revoked',
        message: 'This screen was reset. Pair again with the new code.',
      });
      c.ws.close(CloseCode.PairingRevoked, 'pairing revoked');
    }
  }
}

function assignCode(screenId: string, epoch: number): string {
  for (let salt = 0; ; salt++) {
    const code = pairingCode(screenId, epoch, salt);
    const holder = screenIdByCode.get(code);
    if (!holder || holder === screenId) return code;
  }
}

// ── Screen sockets ───────────────────────────────────────────────────────────

function attachScreen(ws: WebSocket, key: string, epoch: number, name: string): void {
  const screenId = screenIdFromKey(key);

  const previous = screens.get(screenId);
  if (previous) {
    // A second tab, or the kiosk restarting before the old socket timed out.
    screenIdByCode.delete(previous.code);
    previous.ws.close(CloseCode.Replaced, 'replaced by a newer connection');
  }

  const code = assignCode(screenId, epoch);
  const screen: Screen = { ws, screenId, code, epoch, name, state: null };
  screens.set(screenId, screen);
  screenIdByCode.set(code, screenId);

  send(ws, { type: 'welcome', screenId, code, epoch });
  evictStaleControllers(screen);
  const gap = away.get(screenId);
  if (gap) {
    clearTimeout(gap.timer);
    away.delete(screenId);
    for (const h of gap.held) {
      // Not from a phone that has since left, or was dropped by a pairing reset.
      const from = [...(controllers.get(screenId) ?? [])].find((c) => c.ws === h.phone && c.epoch === epoch);
      if (from && h.phone.readyState === WebSocket.OPEN) {
        send(ws, { type: 'command', from: from.id, fromName: from.name, reqId: h.reqId, command: h.command });
      }
    }
  }
  broadcastToControllers(screenId, { type: 'screen', online: true, name });
  announceControllers(screenId);
  console.log(`[mirror] screen ${screenId} online (code ${code}, epoch ${epoch})`);

  ws.on('message', (raw) => {
    const parsed = screenMessageSchema.safeParse(parse(raw));
    if (!parsed.success) return;
    const msg = parsed.data;

    if (msg.type === 'ping') return send(ws, { type: 'pong' });

    if (msg.type === 'state') {
      screen.state = msg.state;
      broadcastToControllers(screenId, { type: 'state', state: msg.state });
      return;
    }

    // reply → only the phone that asked.
    const target = [...(controllers.get(screenId) ?? [])].find((c) => c.id === msg.to);
    if (target) {
      send(target.ws, {
        type: 'reply',
        reqId: msg.reqId,
        ok: msg.ok,
        error: msg.error,
        data: msg.data,
      });
    }
  });

  ws.on('close', () => {
    // Only clean up if this socket is still the registered one (not replaced).
    if (screens.get(screenId)?.ws !== ws) return;
    screens.delete(screenId);
    screenIdByCode.delete(code);
    const gap: Away = {
      held: [],
      timer: setTimeout(() => {
        away.delete(screenId);
        for (const h of gap.held) send(h.phone, { type: 'reply', reqId: h.reqId, ok: false, error: 'The screen is offline.' });
        broadcastToControllers(screenId, { type: 'screen', online: false });
        console.log(`[mirror] screen ${screenId} offline`);
      }, SCREEN_GRACE_MS),
    };
    gap.timer.unref?.();
    away.set(screenId, gap);
  });
}

// ── Controller (phone) sockets ───────────────────────────────────────────────

function attachController(ws: WebSocket, screenId: string, epoch: number, name: string): void {
  const controller: Controller = { ws, id: randomUUID(), name, screenId, epoch };
  controllersOf(screenId).add(controller);

  const screen = screens.get(screenId);
  send(ws, {
    type: 'paired',
    screenId,
    token: controlToken(screenId, epoch),
    controllerId: controller.id,
    screenName: screen?.name ?? null,
    online: Boolean(screen),
  });
  if (screen?.state) send(ws, { type: 'state', state: screen.state });
  announceControllers(screenId);

  ws.on('message', (raw) => {
    const parsed = controllerMessageSchema.safeParse(parse(raw));
    if (!parsed.success) {
      const reqId = (parse(raw) as { reqId?: unknown } | undefined)?.reqId;
      send(ws, {
        type: 'reply',
        reqId: typeof reqId === 'string' ? reqId : '',
        ok: false,
        error: `Invalid command: ${parsed.error.issues[0]?.message ?? 'malformed'}`,
      });
      return;
    }
    const msg = parsed.data;
    if (msg.type === 'ping') return send(ws, { type: 'pong' });

    const target = screens.get(screenId);
    if (!target) {
      const gap = away.get(screenId);
      if (gap && gap.held.length < HELD_COMMANDS) {
        gap.held.push({ phone: ws, reqId: msg.reqId, command: msg.command });
        return;
      }
      send(ws, { type: 'reply', reqId: msg.reqId, ok: false, error: 'The screen is offline.' });
      return;
    }
    send(target.ws, {
      type: 'command',
      from: controller.id,
      fromName: controller.name,
      reqId: msg.reqId,
      command: msg.command,
    });
  });

  ws.on('close', () => {
    controllers.get(screenId)?.delete(controller);
    if (controllers.get(screenId)?.size === 0) controllers.delete(screenId);
    announceControllers(screenId);
  });
}

// ── Handshake ────────────────────────────────────────────────────────────────

function handleConnection(ws: WebSocket, req: IncomingMessage): void {
  missed.set(ws, 0);
  ws.on('pong', () => missed.set(ws, 0));
  ws.on('message', () => missed.set(ws, 0));
  ws.on('error', (err) => console.warn('[mirror] socket error:', err.message));

  let codeAttempts = 0;
  const timer = setTimeout(() => ws.close(CloseCode.HelloTimeout, 'no hello'), HELLO_TIMEOUT_MS);

  const onHello = (raw: RawData) => {
    const parsed = helloSchema.safeParse(parse(raw));
    if (!parsed.success) {
      send(ws, { type: 'error', code: 'bad_hello', message: 'Expected a hello message.' });
      ws.close(CloseCode.BadHello, 'bad hello');
      return;
    }
    const hello = parsed.data;

    if (hello.role === 'screen') {
      clearTimeout(timer);
      ws.off('message', onHello);
      attachScreen(ws, hello.key, hello.epoch, hello.name ?? 'ZORA Mirror');
      return;
    }

    const name = hello.name ?? 'Phone';

    if (hello.code) {
      const screenId = screenIdByCode.get(hello.code);
      const screen = screenId ? screens.get(screenId) : undefined;
      if (!screen) {
        codeAttempts += 1;
        send(ws, {
          type: 'error',
          code: 'unknown_code',
          message: 'No screen is showing that code. Check the number on the mirror.',
        });
        // Let the user retype on the same socket a few times, then hang up.
        if (codeAttempts >= MAX_CODE_ATTEMPTS) ws.close(CloseCode.UnknownCode, 'unknown code');
        return;
      }
      clearTimeout(timer);
      ws.off('message', onHello);
      attachController(ws, screen.screenId, screen.epoch, name);
      return;
    }

    if (hello.screenId && hello.token) {
      const epoch = verifyControlToken(hello.screenId, hello.token);
      const screen = screens.get(hello.screenId);
      if (epoch === null || (screen && screen.epoch !== epoch)) {
        send(ws, {
          type: 'error',
          code: epoch === null ? 'bad_token' : 'pairing_revoked',
          message: 'This pairing is no longer valid. Pair again with the code on the screen.',
        });
        ws.close(epoch === null ? CloseCode.BadToken : CloseCode.PairingRevoked, 'bad token');
        return;
      }
      clearTimeout(timer);
      ws.off('message', onHello);
      attachController(ws, hello.screenId, epoch, name);
      return;
    }

    send(ws, { type: 'error', code: 'bad_hello', message: 'Send a pairing code or a token.' });
    ws.close(CloseCode.BadHello, 'bad hello');
  };

  ws.on('message', onHello);
  ws.on('close', () => clearTimeout(timer));
  void req;
}

/** True when the screen holding this key is connected right now. */
/** Push a message to one screen, if it is connected. */
export function notifyScreen(screenId: string, msg: unknown): boolean {
  const screen = screens.get(screenId);
  if (!screen) return false;
  send(screen.ws, msg);
  return true;
}

export function isScreenOnline(key: string): boolean {
  const id = screenIdFromKey(key);
  return screens.has(id) || away.has(id);
}

export function mirrorStats() {
  let phones = 0;
  for (const set of controllers.values()) phones += set.size;
  return { screensOnline: screens.size, phonesConnected: phones };
}

export function attachMirrorHub(server: Server): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD });

  server.on('upgrade', (req, socket, head) => {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost');
    if (pathname !== MIRROR_WS_PATH) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  wss.on('connection', handleConnection);

  // Drops sockets whose peer vanished without a close frame (Wi-Fi drop,
  // kiosk power-cut), so phones learn the screen is gone within a minute.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      const count = missed.get(ws) ?? 0;
      if (count >= MISSED_PINGS) {
        ws.terminate();
        continue;
      }
      missed.set(ws, count + 1);
      ws.ping();
    }
  }, HEARTBEAT_MS);
  wss.on('close', () => clearInterval(heartbeat));

  return wss;
}
