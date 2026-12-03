/**
 * Phone ↔ relay ↔ screen wire types. Mirrors backend/src/mirror/protocol.ts,
 * which is the validating source of truth — change both together.
 *
 * No runtime code here, so both the React Native app and the plain-DOM
 * screen page can import it.
 */

export interface Garment {
  id?: string;
  name: string;
  category?: string;
  colorName?: string;
  fabric?: string;
  description?: string;
  /** http(s) URL or a data:image/...;base64 URI. */
  imageUrl?: string;
  /** A fit warning to show alongside the try-on. */
  warning?: string;
}

export interface OutfitCard {
  headline: string;
  subhead?: string;
  reasoning?: string[];
  items: Pick<Garment, 'id' | 'name' | 'category' | 'imageUrl'>[];
}

export type MirrorCommand =
  | { action: 'session.start' }
  | { action: 'session.stop' }
  | { action: 'view'; view: 'idle' | 'mirror' }
  | { action: 'tryon.garment'; garment: Garment; prompt?: string }
  | { action: 'tryon.outfit'; garments: Garment[]; prompt?: string }
  | { action: 'tryon.prompt'; prompt: string }
  | { action: 'tryon.clear' }
  | { action: 'outfit.show'; outfit: OutfitCard }
  | { action: 'outfit.hide' }
  | { action: 'snapshot' }
  /** Keep what's on screen now, to compare with another look (the last two are kept). */
  | { action: 'compare.keep'; label?: string }
  | { action: 'compare.show' }
  | { action: 'compare.hide' }
  | { action: 'pairing.reset' };

export type TryOnProvider = 'ikawn' | 'decart';

export type ScreenView = 'idle' | 'mirror' | 'tryon';
export type CameraStatus = 'off' | 'starting' | 'on' | 'error';
export type SessionStatus =
  | 'off'
  | 'connecting'
  | 'connected'
  | 'generating'
  | 'reconnecting'
  | 'error';

/** What the screen publishes; the relay caches it and replays it to phones. */
export interface ScreenState {
  view: ScreenView;
  camera: CameraStatus;
  session: SessionStatus;
  garment: Garment | null;
  prompt: string | null;
  outfit: OutfitCard | null;
  /** Looks kept for comparison, and whether they are on show. */
  compare?: { labels: string[]; showing: boolean };
  /** Last error or notice, for the phone to show. */
  message: { kind: 'error' | 'info'; text: string } | null;
  /** Some live try-on provider is configured on the server. */
  tryonEnabled: boolean;
  /** Which provider is running the current session (null when none is). */
  provider: TryOnProvider | null;
  /** Billed generation seconds in the current session. */
  sessionSeconds: number;
  /** When the screen will end an unattended session to stop billing (epoch ms). */
  autoStopAt: number | null;
  updatedAt: number;
}

export interface SnapshotReply {
  image: string;
}

// ── Messages ─────────────────────────────────────────────────────────────────

export type ServerToScreen =
  | { type: 'welcome'; screenId: string; code: string; epoch: number }
  | { type: 'controllers'; controllers: { id: string; name: string }[] }
  | { type: 'command'; from: string; fromName: string; reqId: string; command: MirrorCommand }
  | { type: 'error'; code: string; message: string }
  /** A phone linked its account (or the data changed): reload /api/mirror/screen-data. */
  | { type: 'refresh' }
  | { type: 'pong' };

export type ServerToController =
  | {
      type: 'paired';
      screenId: string;
      token: string;
      controllerId: string;
      screenName: string | null;
      online: boolean;
    }
  | { type: 'screen'; online: boolean; name?: string }
  | { type: 'state'; state: ScreenState }
  | { type: 'reply'; reqId: string; ok: boolean; error?: string; data?: unknown }
  | { type: 'error'; code: string; message: string }
  | { type: 'pong' };

export const MIRROR_WS_PATH = '/ws/mirror';

/** ws(s)://host/ws/mirror from the REST base URL. */
export function mirrorSocketUrl(apiBase: string): string {
  return apiBase.replace(/^http/i, 'ws').replace(/\/+$/, '') + MIRROR_WS_PATH;
}
