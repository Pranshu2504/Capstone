/**
 * iKawn Mirror live try-on. https://platform.ikawn.com/documentation
 *
 * The SDK is hosted by iKawn and loaded at runtime (their docs ask integrators
 * not to bundle or pin it, so transport upgrades reach us on reload). Our
 * backend creates the session with the account key; the SDK gets only the
 * scoped session response and handles heartbeats, queueing and credentials.
 *
 * Two capabilities, fixed per session:
 *   tryon       garment reference image (+ optional short prompt)
 *   video_edit  prompt-driven edit, used when there is no usable image
 * Switching between them needs a new session.
 */
import { composeOutfit } from '../compose';
import { diag } from '../diag';
import { h264Support, uplinkReport } from '../uplink';
import { ikawnPrompt, type Look } from '../prompts';
import { ShownError, TRYON_UNAVAILABLE } from './messages';
import { fetchImage, photoKey, prepareReference, type LiveProvider, type ProviderCallbacks } from './types';

const SDK_URL = 'https://api.ikawn.com/sdk/mirror.js';

type Capability = 'tryon' | 'video_edit';

interface IkawnLive {
  set(update: { referenceImage?: Blob; prompt?: string }): Promise<unknown>;
  disconnect(): Promise<unknown>;
}

interface IkawnSdk {
  prepareMirrorRuntime(): Promise<void>;
  createMirrorClient(options: {
    appId?: string;
    sessionProvider: (req: { capability: Capability; queue?: boolean }) => Promise<unknown>;
    onUsage?: (usage: { usage_seconds?: number | string }) => void;
    onError?: (error: { message?: string }) => void;
    onQueue?: (q: { position?: number; status?: string }) => void;
    onStage?: (s: { stage?: string; elapsed_ms?: number }) => void;
    onStats?: (s: { rtt_ms?: number; frames_per_second?: number; packet_loss_ratio?: number }) => void;
  }): {
    connect(
      stream: MediaStream,
      options: {
        capability: Capability;
        prompt?: string;
        referenceImage?: Blob;
        signal?: AbortSignal;
        onRemoteStream: (stream: MediaStream) => void;
      },
    ): Promise<IkawnLive>;
  };
}

let sdkPromise: Promise<IkawnSdk> | null = null;

function loadSdk(): Promise<IkawnSdk> {
  if (!sdkPromise) {
    sdkPromise = (import(/* @vite-ignore */ SDK_URL) as Promise<IkawnSdk>).catch((err) => {
      sdkPromise = null; // let a later attempt retry the download
      console.warn('[ikawn] could not load the SDK:', errorText(err));
      throw new ShownError(TRYON_UNAVAILABLE);
    });
  }
  return sdkPromise;
}

export type CreateIkawnSession = (req: {
  capability: Capability;
  queue?: boolean;
  idempotencyKey: string;
}) => Promise<unknown>;

/** Errors that mean the session is gone, not that one update was refused. */
const SESSION_GONE = /session ended|unable to apply update|interrupt|disconnect|connection (lost|closed|failed)|stream/i;

/** Drops tolerated within this window before giving up and telling the user. */
const RECOVERY_WINDOW_MS = 2 * 60_000;
const MAX_RECOVERIES = 5;
const REFERENCES_KEPT = 80;

interface Current {
  camera: MediaStream;
  capability: Capability;
  ref: Blob | null;
  prompt: string;
}

export class IkawnProvider implements LiveProvider {
  readonly name = 'ikawn' as const;
  /**
   * iKawn's examples capture 640×480. Its LiveKit transport uploads the camera
   * at up to 4 Mbps at whatever size it is given, and 720p on a weak uplink
   * (Wi-Fi on the Jetson) gets the stream cut as "stream_interrupted". Output
   * is still delivered at 720p.
   */
  readonly camera = { width: 640, height: 480, frameRate: 24 };

  private live: IkawnLive | null = null;
  private capability: Capability | null = null;
  private abort: AbortController | null = null;
  /** Bumped on every open/teardown so callbacks from an old session are ignored. */
  private generation = 0;
  /** What is on the person now, so a dropped session can be restored as it was. */
  private current: Current | null = null;
  private recoveries: number[] = [];
  private recovering = false;
  private watchdog: ReturnType<typeof setInterval> | undefined;
  private waiting: ReturnType<typeof setInterval> | undefined;
  /** One update at a time: iKawn applies them in order and rejects overlaps. */
  private queue: Promise<unknown> = Promise.resolve();
  /** Same Blob object for the same URL: iKawn skips re-uploading it. */
  private refCache = new Map<string, Blob>();

  constructor(
    private createSession: CreateIkawnSession,
    private cb: ProviderCallbacks,
  ) {}

  get isOpen(): boolean {
    return this.live !== null || this.abort !== null || this.recovering;
  }

  async prepare(): Promise<void> {
    const sdk = await loadSdk();
    await sdk.prepareMirrorRuntime();
  }

  private async prepared(url: string): Promise<Blob | null> {
    const key = photoKey(url);
    const cached = this.refCache.get(key);
    if (cached) return cached;
    const raw = await fetchImage(url);
    const blob = raw && (await prepareReference(raw));
    if (blob) this.keep(key, blob);
    return blob;
  }

  private keep(key: string, blob: Blob) {
    this.refCache.set(key, blob);
    if (this.refCache.size > REFERENCES_KEPT) this.refCache.delete(this.refCache.keys().next().value!);
  }

  async preload(url: string): Promise<void> {
    await this.prepared(url);
  }

  private async reference(url: string | undefined): Promise<Blob | null> {
    if (!url) return null;
    return this.prepared(url);
  }

  /** Several garments → one stitched outfit image, cached per combination. */
  private async outfitReference(look: Look): Promise<Blob | null> {
    const garments = look.outfit ?? [];
    const key = `outfit:${garments.map((g) => (g.imageUrl ? photoKey(g.imageUrl) : g.name)).join('|')}`;
    const cached = this.refCache.get(key);
    if (cached) return cached;
    const composed = await composeOutfit(garments);
    if (!composed) return null;
    if (composed.missing.length) {
      this.cb.onNotice('info', `Left out ${composed.missing.map((g) => g.name).join(', ')}: no photo could be loaded.`);
    }
    this.keep(key, composed.image);
    return composed.image;
  }

  apply(camera: MediaStream, look: Look): Promise<void> {
    const run = this.queue.then(() => this.applyNow(camera, look));
    this.queue = run.catch(() => {});
    return run;
  }

  private async applyNow(camera: MediaStream, look: Look): Promise<void> {
    const ref = look.outfit?.length
      ? await this.outfitReference(look)
      : await this.reference(look.garment?.imageUrl);
    // A garment that has a photo is only ever drawn from it: from words alone the
    // model makes up its own version.
    const photographed = (look.outfit ?? (look.garment ? [look.garment] : [])).some((g) => g.imageUrl);
    if (!ref && photographed) throw new ShownError("Couldn't load that garment's photo. Pick it again.");
    const capability: Capability = ref ? 'tryon' : 'video_edit';
    const prompt = ikawnPrompt(look, Boolean(ref));
    this.current = { camera, capability, ref, prompt };

    if (this.live && this.capability === capability) {
      try {
        // prompt is '' with an image: the SDK resets to its clothing-only default.
        await this.live.set(ref ? { referenceImage: ref, prompt } : { prompt });
        return;
      } catch (err) {
        // The session died under us ("Session ended" / "Unable to apply
        // update"). Open a fresh one with the new garment instead of failing.
        if (!SESSION_GONE.test(errorText(err))) throw err;
        this.cb.onNotice('info', 'One moment, bringing your look back.');
      }
    }
    if (this.live || this.abort) this.teardown(false);
    await this.open(camera, capability, ref, prompt);
  }

  private async open(camera: MediaStream, capability: Capability, ref: Blob | null, prompt: string) {
    // Never two sessions at once: the account allows one, and a leaked one bills.
    if (this.live || this.abort) this.teardown(false);
    const sdk = await loadSdk();
    await sdk.prepareMirrorRuntime();

    // One key per deliberate connection; the SDK reuses it on its own retries.
    const idempotencyKey = crypto.randomUUID();
    const abort = new AbortController();
    this.abort = abort;
    const gen = ++this.generation;
    // Frames can arrive before connect() resolves; don't step back from "generating".
    let gotOutput = false;
    this.cb.onState(this.recovering ? 'reconnecting' : 'connecting');
    // Only a real queue is worth telling people about; the loader says the rest.
    const waiting = (queued: boolean) => {
      if (gen === this.generation) this.cb.onWaiting?.(queued ? 'queue' : null);
    };
    waiting(false);

    let stats = 0;
    diag('browser can send H.264:', h264Support());
    diag('connecting,', capability, ref ? `reference ${ref.type} ${Math.round(ref.size / 1024)} kB` : 'no reference');
    const client = sdk.createMirrorClient({
      appId: 'zora.mirror',
      sessionProvider: ({ capability: cap, queue }) => this.createSession({ capability: cap, queue, idempotencyKey }),
      onStage: (s) => {
        diag('stage', s.stage ?? '?', s.elapsed_ms ?? 0, 'ms');
        waiting(false);
      },
      // The first few readings are enough to tell whether video is flowing.
      onStats: (s) => {
        if (stats++ % 5 === 0 && stats <= 40) diag('link rtt', s.rtt_ms ?? '?', 'fps', s.frames_per_second ?? '?', 'loss', s.packet_loss_ratio ?? '?');
      },
      onQueue: ({ status }) => waiting(status === 'queued'),
      onUsage: (u) => {
        const s = Number(u.usage_seconds);
        if (gen === this.generation && Number.isFinite(s)) this.cb.onTick(Math.round(s));
      },
      onError: (e) => {
        if (gen !== this.generation) return;
        const text = e.message ?? 'session error';
        diag('sdk error:', text);
        // A dropped stream is recovered quietly; anything else is shown.
        if (this.live && SESSION_GONE.test(text)) this.recover(text);
        else {
          console.warn('[ikawn]', text);
          this.cb.onNotice('error', TRYON_UNAVAILABLE);
        }
      },
    });

    try {
      const live = await client.connect(camera, {
        capability,
        ...(ref ? { referenceImage: ref } : {}),
        prompt,
        signal: abort.signal,
        onRemoteStream: (out) => {
          if (gen !== this.generation) return; // closed meanwhile
          gotOutput = true;
          diag('remote stream:', out.getVideoTracks().length, 'video track(s)');
          waiting(false);
          this.cb.onOutput(out);
          this.cb.onState('generating');
          this.watch(out, gen);
        },
      });
      if (gen !== this.generation) {
        // close() ran while we were connecting: don't leak a billed session.
        void live.disconnect().catch(() => {});
        throw new ShownError('Try-on was cancelled.');
      }
      diag('connected');
      // Connected but nothing drawn yet: note what is moving, a few times.
      if (!gotOutput) {
        let checks = 0;
        this.waiting = setInterval(() => {
          if (gen !== this.generation || gotOutput || ++checks > 8) return clearInterval(this.waiting);
          void uplinkReport().then((line) => diag('waiting for video:', line));
        }, 6000);
      }
      this.live = live;
      this.capability = capability;
      this.abort = null;
      if (!gotOutput) this.cb.onState('connected');
    } catch (err) {
      diag('connect failed:', err);
      if (gen === this.generation) {
        this.abort = null;
        this.cb.onOutput(null);
        this.cb.onState('disconnected');
      }
      throw err;
    }
  }

  /** The output track ending means iKawn stopped sending: treat it as a drop. */
  private watch(out: MediaStream, gen: number) {
    clearInterval(this.watchdog);
    this.watchdog = setInterval(() => {
      if (gen !== this.generation) return clearInterval(this.watchdog);
      const track = out.getVideoTracks()[0];
      if (this.live && (!track || track.readyState === 'ended')) this.recover('output ended');
    }, 2000);
  }

  /**
   * Reopens a dropped session and puts the same garment(s) back on. Gives up
   * after MAX_RECOVERIES drops in RECOVERY_WINDOW_MS and says why.
   */
  private recover(reason: string) {
    const restore = this.current;
    if (this.recovering || !restore) return;
    const now = Date.now();
    this.recoveries = this.recoveries.filter((t) => now - t < RECOVERY_WINDOW_MS);
    if (this.recoveries.length >= MAX_RECOVERIES) {
      this.close();
      this.cb.onNotice('error', "The connection keeps dropping. Check the mirror's Wi-Fi, then pick the garment again.");
      return;
    }
    this.recoveries.push(now);
    this.recovering = true;
    diag('session dropped, reconnecting:', reason);
    this.teardown(false);
    this.cb.onState('reconnecting');

    const run = this.queue
      .then(() => {
        // A garment change may already have reopened the session; don't open a second.
        if (this.live) return;
        const c = this.current ?? restore;
        return this.open(c.camera, c.capability, c.ref, c.prompt);
      })
      .catch((err) => {
        console.warn('[ikawn] could not reconnect:', errorText(err));
        this.cb.onNotice('error', TRYON_UNAVAILABLE);
      })
      .finally(() => {
        this.recovering = false;
      });
    this.queue = run;
  }

  /** Ends the session. `emit` tells the screen it is over (false while reconnecting). */
  private teardown(emit: boolean): void {
    this.generation++;
    clearInterval(this.watchdog);
    clearInterval(this.waiting);
    this.abort?.abort();
    this.abort = null;
    const live = this.live;
    this.live = null;
    this.capability = null;
    // Explicit disconnect ends billing now instead of after the ~90 s watchdog.
    if (live) void live.disconnect().catch(() => {});
    if (emit) {
      this.cb.onOutput(null);
      this.cb.onState('disconnected');
    }
  }

  close(): void {
    this.current = null;
    this.recoveries = [];
    this.recovering = false;
    this.teardown(true);
  }
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
