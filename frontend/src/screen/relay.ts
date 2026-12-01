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
const PING_MS = 25_000;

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
    this.open();
  }

  stop(): void {
    this.closed = true;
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
    this.send({ type: 'reply', to, reqId, ok, ...extra });
  }

  private send(msg: unknown): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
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
      this.pingTimer = setInterval(() => this.send({ type: 'ping' }), PING_MS);
    };

    ws.onmessage = (event) => {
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

    ws.onclose = () => {
      clearInterval(this.pingTimer);
      if (this.ws !== ws) return;
      this.ws = null;
      this.setInfo({ status: 'offline', controllers: [] });
      if (this.closed) return;
      const delay = Math.min(15_000, 1000 * 2 ** this.retry++);
      this.retryTimer = setTimeout(() => this.open(), delay);
    };
  }
}
