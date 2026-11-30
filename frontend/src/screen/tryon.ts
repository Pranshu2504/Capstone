/**
 * Camera + Decart realtime session for the mirror display.
 *
 * Two independent pieces, because they cost different things:
 *   - the camera is free, so "mirror" view keeps it on with no session;
 *   - a Decart session bills per generated second, so it is opened only for
 *     a try-on and closed on clear/stop (or by the screen's idle timer).
 */
import {
  createDecartClient,
  models,
  resolveFpsNumber,
  type ConnectionState,
  type DecartSDKError,
  type RealTimeClient,
} from '@decartai/sdk';

import type { Garment } from '@/mirror/protocol';

export interface TryOnCallbacks {
  onSessionState: (state: ConnectionState) => void;
  onOutput: (stream: MediaStream | null) => void;
  onTick: (seconds: number) => void;
  onError: (message: string) => void;
}

const isFirefox = typeof navigator !== 'undefined' && /firefox/i.test(navigator.userAgent);

// ── Prompts ─────────────────────────────────────────────────────────────────

/** Which garment slot the model should replace, from the wardrobe category. */
function slotFor(g: Garment): string {
  const text = `${g.category ?? ''} ${g.name}`.toLowerCase();
  if (/dress|jumpsuit|romper|one-?piece|saree|sari|gown/.test(text)) return 'outfit';
  if (/skirt/.test(text)) return 'skirt';
  if (/short/.test(text)) return 'shorts';
  if (/bottom|pant|trouser|jean|chino|jogger|legging/.test(text)) return 'pants';
  return 'top';
}

/** "Substitute the current top with a navy wool overshirt, …" — the form Decart's docs use. */
export function promptForGarment(g: Garment): string {
  const name = g.name.trim();
  const lower = name.toLowerCase();
  const adjectives = [g.colorName, g.fabric]
    .filter((s): s is string => Boolean(s && s.trim()))
    .filter((s) => !lower.includes(s.toLowerCase()));
  const phrase = [...adjectives, name].join(' ');
  const article = /^[aeiou]/i.test(phrase) ? 'an' : 'a';
  const detail = g.description?.trim() ? `, ${g.description.trim()}` : '';
  return `Substitute the current ${slotFor(g)} with ${article} ${phrase}${detail}`;
}

/** Lets the phone send "red leather jacket" without knowing the prompt format. */
export function normalisePrompt(text: string): string {
  const t = text.trim();
  if (/^(substitute|replace|change|swap|wear|put|dress)/i.test(t)) return t;
  return `Substitute the current top with ${/^(a|an|the)\s/i.test(t) ? t : `a ${t}`}`;
}

/**
 * Hands Decart bytes rather than a URL where we can, so a reference image does
 * not depend on Decart's servers being able to reach (or still being allowed
 * to read) a signed URL. If the fetch is blocked (CORS), fall back to the URL.
 */
async function resolveImage(url: string | undefined): Promise<Blob | string | undefined> {
  if (!url) return undefined;
  if (url.startsWith('data:')) return url;
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) throw new Error(String(res.status));
    return await res.blob();
  } catch {
    return url;
  }
}

// ── Engine ──────────────────────────────────────────────────────────────────

export class TryOnEngine {
  readonly model: ReturnType<typeof models.realtime>;
  private client: ReturnType<typeof createDecartClient>;
  private camera: MediaStream | null = null;
  private rt: RealTimeClient | null = null;
  private connecting: Promise<RealTimeClient> | null = null;

  constructor(
    private getToken: () => Promise<string>,
    private cb: TryOnCallbacks,
    private opts: { fast?: boolean; deviceId?: string; model?: string } = {},
  ) {
    // The server's DECART_MODEL decides; tokens are minted for that model only.
    this.model = models.realtime((opts.model ?? 'lucy-vton-latest') as 'lucy-vton-latest');
    this.client = createDecartClient({ apiKeyProvider: () => this.getToken() });
  }

  get cameraStream(): MediaStream | null {
    return this.camera;
  }

  get sessionOpen(): boolean {
    return this.rt !== null || this.connecting !== null;
  }

  async startCamera(): Promise<MediaStream> {
    if (this.camera?.active) return this.camera;
    const fps = resolveFpsNumber(this.model.fps, 25);
    const request = navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        ...(this.opts.deviceId ? { deviceId: { exact: this.opts.deviceId } } : {}),
        width: { ideal: this.model.width },
        height: { ideal: this.model.height },
        frameRate: { ideal: fps },
      },
    });
    // An unanswered permission prompt never settles. On a kiosk nobody is
    // there to click it, so fail loudly instead of leaving the phone waiting.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () =>
          reject(
            new Error(
              'The camera did not start. Allow camera access for this page (the kiosk profile should grant it automatically).',
            ),
          ),
        15_000,
      );
    });
    try {
      this.camera = await Promise.race([request, timeout]);
    } finally {
      clearTimeout(timer);
    }
    // If the prompt is answered after we gave up, release the camera.
    request.then((s) => s !== this.camera && s.getTracks().forEach((t) => t.stop())).catch(() => {});
    return this.camera;
  }

  stopCamera(): void {
    this.camera?.getTracks().forEach((t) => t.stop());
    this.camera = null;
  }

  /** Puts a garment (or free-text look) on the person, opening a session if needed. */
  async apply(look: { prompt: string; imageUrl?: string; enhance?: boolean }): Promise<void> {
    const image = await resolveImage(look.imageUrl);
    // With a reference image the prompt is already specific; enhancement
    // tends to drift from the actual garment, so only enhance text-only looks.
    const enhance = look.enhance ?? !image;

    if (this.rt) {
      await this.rt.set({ prompt: look.prompt, image: image ?? null, enhance });
      return;
    }
    await this.open({ prompt: { text: look.prompt, enhance }, image });
  }

  private async open(initialState: {
    prompt: { text: string; enhance: boolean };
    image?: Blob | string;
  }): Promise<void> {
    if (this.connecting) {
      // A second command arrived mid-dial: wait, then apply it on top.
      const rt = await this.connecting;
      await rt.set({ prompt: initialState.prompt.text, image: initialState.image ?? null, enhance: initialState.prompt.enhance });
      return;
    }

    const stream = await this.startCamera();
    this.cb.onSessionState('connecting');

    this.connecting = this.client.realtime.connect(stream, {
      model: this.model,
      // A mirror: flip the input so text on clothes reads correctly and
      // left/right match the viewer's body.
      mirror: true,
      ...(this.opts.fast ? { speed: 'fast' as const } : {}),
      // Firefox's H.264 depends on the OpenH264 plugin, which is unreliable
      // on ARM Linux (the Jetson). VP8 is built in everywhere.
      ...(isFirefox ? { preferredVideoCodec: 'vp8' as const } : {}),
      onRemoteStream: (out) => this.cb.onOutput(out),
      onCapacityWait: ({ retryAfterMs }) =>
        this.cb.onError(`Decart is busy, retrying in ${Math.ceil(retryAfterMs / 1000)} s…`),
      initialState,
    });

    try {
      const rt = await this.connecting;
      this.rt = rt;
      rt.on('connectionChange', this.handleState);
      rt.on('generationTick', this.handleTick);
      rt.on('error', this.handleError);
      rt.on('sessionEnded', ({ reason }) => {
        this.cb.onError(`Try-on session ended: ${String(reason).replace(/_/g, ' ')}`);
        this.close();
      });
      this.cb.onSessionState(rt.getConnectionState());
    } catch (err) {
      this.cb.onSessionState('disconnected');
      this.cb.onOutput(null);
      throw err;
    } finally {
      this.connecting = null;
    }
  }

  /** Ends the billed session; the camera stays on. */
  close(): void {
    const rt = this.rt;
    this.rt = null;
    if (rt) {
      rt.off('connectionChange', this.handleState);
      rt.off('generationTick', this.handleTick);
      rt.off('error', this.handleError);
      rt.disconnect();
    }
    this.cb.onOutput(null);
    this.cb.onSessionState('disconnected');
  }

  shutdown(): void {
    this.close();
    this.stopCamera();
  }

  private handleState = (s: ConnectionState) => {
    this.cb.onSessionState(s);
    if (s === 'disconnected' && this.rt) {
      // SDK gave up reconnecting.
      this.rt = null;
      this.cb.onOutput(null);
    }
  };

  private handleTick = ({ seconds }: { seconds: number }) => this.cb.onTick(seconds);

  private handleError = (e: DecartSDKError) => this.cb.onError(describeError(e));
}

export function describeError(e: unknown): string {
  const err = e as { code?: string; message?: string; name?: string };
  switch (err?.code) {
    case 'INVALID_API_KEY':
    case 'TOKEN_EXPIRED':
      return 'Decart rejected the session token. Check DECART_API_KEY on the server.';
    case 'WEB_RTC_ERROR':
      return 'Video connection to Decart failed. Check the network.';
    case 'MODEL_NOT_FOUND':
      return 'The try-on model is unavailable on this Decart account.';
  }
  if (err?.name === 'NotAllowedError') return 'Camera permission was denied.';
  if (err?.name === 'NotFoundError' || err?.name === 'OverconstrainedError')
    return 'No camera found. Plug in the webcam and reload.';
  if (err?.name === 'NotReadableError') return 'The camera is in use by another program.';
  return err?.message || 'Something went wrong.';
}
