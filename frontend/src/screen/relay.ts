/**
 * The screen's link to the relay. Reconnects forever with backoff: a kiosk
 * has nobody to press "retry", and Render's free tier can take ~30 s to wake.
 */
import {
  mirrorSocketUrl,
  type MirrorCommand,
  type ScreenState,
  type ServerToScreen,
} from '@/mirror/protocol';

const KEY_STORAGE = 'zora.screen.key';
const EPOCH_STORAGE = 'zora.screen.epoch';
const PING_MS = 10_000;
/** Nothing heard for this long (pings are answered): the line is dead, whatever the browser says. */
const SILENT_MS = 25_000;
const RETRY_MAX_MS = 5_000;
const REPLIES_KEPT = 20;
/** The relay's close code for "a newer connection took over this screen" (backend mirror/protocol). */
const REPLACED = 4009;

export type RelayStatus = 'connecting' | 'online' | 'offline';

export interface RelayInfo {
  status: RelayStatus;
  code: string | null;
  screenId: string | null;
  controllers: { id: string; name: string }[];
}

export interface IncomingCommand {
  from: string;
  fromName: string;
  reqId: string;
  command: MirrorCommand;
}

/** The screen's secret. Generated once; clearing site data makes a "new" screen. */
export function screenKey(): string {
  let key = localStorage.getItem(KEY_STORAGE);
  if (!key) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    key = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(KEY_STORAGE, key);
  }
  return key;
}

/** Pairing generation; a reset bumps it and unlinks the account. */
export function epoch(): number {
  return Number(localStorage.getItem(EPOCH_STORAGE) ?? 0) || 0;
}

export class ScreenRelay {
  private ws: WebSocket | null = null;
  private retry = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private closed = false;
  private lastState: ScreenState | null = null;
  private heardAt = 0;
  /** Answers that couldn't be sent while the line was down. */
  private unsent: unknown[] = [];
  private wake = () => {
    if (!this.closed && !this.ws) this.reopen();
  };

  info: RelayInfo = { status: 'connecting', code: null, screenId: null, controllers: [] };

  constructor(
    private apiBase: string,
    private name: string,
    private onInfo: (info: RelayInfo) => void,
    private onCommand: (cmd: IncomingCommand) => void,
    private onRefresh: () => void = () => {},
  ) {}

  start(): void {
    this.closed = false;
    globalThis.addEventListener?.('online', this.wake);
    globalThis.addEventListener?.('focus', this.wake);
    this.open();
  }

  stop(): void {
    this.closed = true;
    globalThis.removeEventListener?.('online', this.wake);
    globalThis.removeEventListener?.('focus', this.wake);
    clearTimeout(this.retryTimer);
    clearInterval(this.pingTimer);
    this.ws?.close();
  }

  /** New code; every paired phone is dropped by the relay. */
  resetPairing(): void {
    localStorage.setItem(EPOCH_STORAGE, String(epoch() + 1));
    this.ws?.close();
  }

  publishState(state: ScreenState): void {
    this.lastState = state;
    this.send({ type: 'state', state });
  }

  reply(to: string, reqId: string, ok: boolean, extra: { error?: string; data?: unknown } = {}) {
    const msg = { type: 'reply', to, reqId, ok, ...extra };
    if (!this.send(msg)) this.unsent = [...this.unsent, msg].slice(-REPLIES_KEPT);
  }

  private send(msg: unknown): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  private reopen(): void {
    clearTimeout(this.retryTimer);
    this.open();
  }

  /** The socket is gone: say so and try again shortly. */
  private lost(): void {
    clearInterval(this.pingTimer);
    this.ws = null;
    this.setInfo({ status: 'offline', controllers: [] });
    if (this.closed) return;
    const delay = Math.min(RETRY_MAX_MS, 500 * 2 ** this.retry++);
    this.retryTimer = setTimeout(() => this.open(), delay);
  }

  private setInfo(patch: Partial<RelayInfo>): void {
    this.info = { ...this.info, ...patch };
    this.onInfo(this.info);
  }

  private open(): void {
    this.setInfo({ status: 'connecting' });
    const ws = new WebSocket(mirrorSocketUrl(this.apiBase));
    this.ws = ws;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({ type: 'hello', role: 'screen', key: screenKey(), epoch: epoch(), name: this.name }),
      );
      clearInterval(this.pingTimer);
      this.heardAt = Date.now();
      this.pingTimer = setInterval(() => {
        if (Date.now() - this.heardAt < SILENT_MS) return void this.send({ type: 'ping' });
        // close() on a dead line can take minutes to report back: don't wait for it.
        ws.onclose = ws.onmessage = null;
        ws.close();
        this.lost();
      }, PING_MS);
    };

    ws.onmessage = (event) => {
      this.heardAt = Date.now();
      let msg: ServerToScreen;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      switch (msg.type) {
        case 'welcome':
          this.retry = 0;
          this.setInfo({ status: 'online', code: msg.code, screenId: msg.screenId });
          // Phones attached while we were away get the current picture at once.
          if (this.lastState) this.publishState(this.lastState);
          for (const reply of this.unsent.splice(0)) this.send(reply);
          break;
        case 'controllers':
          this.setInfo({ controllers: msg.controllers });
          break;
        case 'command':
          this.onCommand(msg);
          break;
        case 'refresh':
          this.onRefresh();
          break;
        case 'error':
          console.warn('[relay]', msg.code, msg.message);
          break;
      }
    };

    ws.onclose = (event) => {
      if (this.ws !== ws) return;
      if (event?.code === REPLACED) {
        // Another window is showing this mirror. Fighting it for the link would
        // drop the phone every few seconds; take it back only if this one is used.
        clearInterval(this.pingTimer);
        this.ws = null;
        this.setInfo({ status: 'offline', controllers: [] });
        return;
      }
      this.lost();
    };
  }
}
