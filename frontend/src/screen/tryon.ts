/**
 * Camera + live try-on for the mirror display.
 *
 * The camera is free, so "mirror" view keeps it on with no session. A try-on
 * session bills per second, so it opens on the first garment and closes on
 * clear/stop (or the screen's idle timer).
 *
 * Providers are tried in order (primary, then fallback). If the primary cannot
 * open a session — no credit, SDK unsupported in this browser, service down —
 * the engine quietly opens the fallback instead.
 */
import type { TryOnProvider } from '@/mirror/protocol';

import type { Look } from './prompts';
import { publicError, ShownError, TRYON_UNAVAILABLE } from './providers/messages';
import type { LiveProvider, LiveState } from './providers/types';

export interface EngineCallbacks {
  onState: (state: LiveState) => void;
  onProvider: (name: TryOnProvider | null) => void;
  onNotice: (kind: 'error' | 'info', text: string) => void;
}

/** Enough for the wardrobe strip without holding hundreds of photos in memory. */
const PRELOAD_MAX = 60;

export class TryOnEngine {
  private camera: MediaStream | null = null;
  private active: LiveProvider | null = null;

  constructor(
    /** In preference order. */
    private providers: LiveProvider[],
    private cb: EngineCallbacks,
  ) {}

  get cameraStream(): MediaStream | null {
    return this.camera;
  }

  get sessionOpen(): boolean {
    return this.providers.some((p) => p.isOpen);
  }

  get hasProvider(): boolean {
    return this.providers.length > 0;
  }

  /** Loads provider code ahead of time. Free; failures surface later on apply. */
  prepare(): void {
    for (const p of this.providers) void p.prepare().catch(() => {});
  }

  /** Readies garment photos one at a time; returns a function that stops it. */
  preload(urls: string[]): () => void {
    let stopped = false;
    void (async () => {
      for (const url of urls.slice(0, PRELOAD_MAX)) {
        if (stopped) return;
        for (const p of this.providers) await p.preload?.(url).catch(() => {});
      }
    })();
    return () => {
      stopped = true;
    };
  }

  async startCamera(): Promise<MediaStream> {
    if (this.camera?.active) return this.camera;
    // The preferred provider's capture size (iKawn: 640×480; Decart: 720p).
    const want = this.providers[0]?.camera ?? { width: 1280, height: 720, frameRate: 25 };
    const request = navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { width: { ideal: want.width }, height: { ideal: want.height }, frameRate: { ideal: want.frameRate } },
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

  async apply(look: Look): Promise<void> {
    if (!this.providers.length) {
      throw new Error(TRYON_UNAVAILABLE);
    }
    const camera = await this.startCamera();

    // An open session takes the change in place: no reconnect, no new billing start.
    if (this.active?.isOpen) {
      try {
        await this.active.apply(camera, look);
      } catch (err) {
        throw new ShownError(publicError(err));
      }
      return;
    }

    let lastError: unknown;
    for (const [i, provider] of this.providers.entries()) {
      try {
        this.cb.onProvider(provider.name);
        await provider.apply(camera, look);
        this.active = provider;
        return;
      } catch (err) {
        lastError = err;
        provider.close();
        const next = this.providers[i + 1];
        if (!next) break;
        console.warn(`[tryon] ${provider.name} could not start, trying ${next.name}:`, message(err));
      }
    }
    this.active = null;
    this.cb.onProvider(null);
    // Whatever went wrong inside a provider, people see only words we wrote.
    throw new ShownError(publicError(lastError));
  }

  /** Ends the billed session; the camera stays on. */
  close(): void {
    for (const p of this.providers) if (p.isOpen) p.close();
    this.active = null;
    this.cb.onProvider(null);
  }

  shutdown(): void {
    this.close();
    this.stopCamera();
  }
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function describeCameraError(e: unknown): string {
  const err = e as { name?: string; message?: string };
  if (err?.name === 'NotAllowedError') return 'Camera permission was denied.';
  if (err?.name === 'NotFoundError' || err?.name === 'OverconstrainedError')
    return 'No camera found. Plug in the webcam and reload.';
  if (err?.name === 'NotReadableError') return 'The camera is in use by another program.';
  return err?.message || 'Something went wrong.';
}
