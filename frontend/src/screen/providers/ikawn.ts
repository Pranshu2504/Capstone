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
import { ikawnPrompt, type Look } from '../prompts';
import { fetchImage, type LiveProvider, type ProviderCallbacks } from './types';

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
      throw new Error(`Could not load the iKawn SDK (${err instanceof Error ? err.message : err}).`);
    });
  }
  return sdkPromise;
}

export type CreateIkawnSession = (req: {
  capability: Capability;
  queue?: boolean;
  idempotencyKey: string;
}) => Promise<unknown>;

export class IkawnProvider implements LiveProvider {
  readonly name = 'ikawn' as const;
  private live: IkawnLive | null = null;
  private capability: Capability | null = null;
  private abort: AbortController | null = null;
  /** Same Blob object for the same URL: iKawn skips re-uploading it. */
  private refCache = new Map<string, Blob>();

  constructor(
    private createSession: CreateIkawnSession,
    private cb: ProviderCallbacks,
  ) {}

  get isOpen(): boolean {
    return this.live !== null || this.abort !== null;
  }

  async prepare(): Promise<void> {
    const sdk = await loadSdk();
    await sdk.prepareMirrorRuntime();
  }

  private async reference(url: string | undefined): Promise<Blob | null> {
    if (!url) return null;
    const cached = this.refCache.get(url);
    if (cached) return cached;
    const blob = await fetchImage(url);
    if (blob) {
      if (this.refCache.size > 20) this.refCache.clear();
      this.refCache.set(url, blob);
    } else {
      this.cb.onNotice('info', "Couldn't load the garment photo, so the look is drawn from its description.");
    }
    return blob;
  }

  /** Several garments → one stitched outfit image, cached per combination. */
  private async outfitReference(look: Look): Promise<Blob | null> {
    const garments = look.outfit ?? [];
    const key = `outfit:${garments.map((g) => g.imageUrl ?? g.name).join('|')}`;
    const cached = this.refCache.get(key);
    if (cached) return cached;
    const composed = await composeOutfit(garments);
    if (!composed) {
      this.cb.onNotice('info', "Couldn't load the garment photos, so the outfit is drawn from its description.");
      return null;
    }
    if (composed.missing.length) {
      this.cb.onNotice('info', `No photo for ${composed.missing.map((g) => g.name).join(', ')}: drawn from the description.`);
    }
    if (this.refCache.size > 20) this.refCache.clear();
    this.refCache.set(key, composed.image);
    return composed.image;
  }

  async apply(camera: MediaStream, look: Look): Promise<void> {
    const ref = look.outfit?.length
      ? await this.outfitReference(look)
      : await this.reference(look.garment?.imageUrl);
    const capability: Capability = ref ? 'tryon' : 'video_edit';
    const prompt = ikawnPrompt(look, Boolean(ref));

    if (this.live && this.capability === capability) {
      await this.live.set(ref ? { referenceImage: ref, prompt } : { prompt });
      return;
    }
    if (this.isOpen) this.close();
    await this.open(camera, capability, ref, prompt);
  }

  private async open(camera: MediaStream, capability: Capability, ref: Blob | null, prompt: string) {
    const sdk = await loadSdk();
    await sdk.prepareMirrorRuntime();

    // One key per deliberate connection; the SDK reuses it on its own retries.
    const idempotencyKey = crypto.randomUUID();
    const abort = new AbortController();
    this.abort = abort;
    // Frames can arrive before connect() resolves; don't step back from "generating".
    let gotOutput = false;
    this.cb.onState('connecting');

    const client = sdk.createMirrorClient({
      appId: 'zora.mirror',
      sessionProvider: ({ capability: cap, queue }) => this.createSession({ capability: cap, queue, idempotencyKey }),
      onUsage: (u) => {
        const s = Number(u.usage_seconds);
        if (Number.isFinite(s)) this.cb.onTick(Math.round(s));
      },
      onError: (e) => this.cb.onNotice('error', `iKawn: ${e.message ?? 'session error'}`),
      onQueue: (q) => {
        if (q.status !== 'admitted') {
          this.cb.onNotice('info', `Waiting for a free try-on slot${q.position ? ` (#${q.position})` : ''}…`);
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
          if (this.abort !== abort && this.live === null) return; // closed meanwhile
          gotOutput = true;
          this.cb.onOutput(out);
          this.cb.onState('generating');
        },
      });
      if (this.abort !== abort) {
        // close() ran while we were connecting: don't leak a billed session.
        void live.disconnect().catch(() => {});
        throw new Error('Try-on was cancelled.');
      }
      this.live = live;
      this.capability = capability;
      this.abort = null;
      if (!gotOutput) this.cb.onState('connected');
    } catch (err) {
      if (this.abort === abort) this.abort = null;
      this.cb.onOutput(null);
      this.cb.onState('disconnected');
      throw err;
    }
  }

  close(): void {
    this.abort?.abort();
    this.abort = null;
    const live = this.live;
    this.live = null;
    this.capability = null;
    // Explicit disconnect ends billing now instead of after the ~90 s watchdog.
    if (live) void live.disconnect().catch(() => {});
    this.cb.onOutput(null);
    this.cb.onState('disconnected');
  }
}
