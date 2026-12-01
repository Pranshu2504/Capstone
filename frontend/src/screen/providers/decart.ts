/**
 * Decart Lucy VTON realtime try-on. https://docs.platform.decart.ai
 *
 * Our backend mints a short-lived client token per dial; the SDK calls the
 * provider before every connect and reconnect.
 */
import {
  createDecartClient,
  models,
  type ConnectionState,
  type DecartSDKError,
  type RealTimeClient,
} from '@decartai/sdk';

import { composeOutfit } from '../compose';
import { decartPrompt, type Look } from '../prompts';
import { fetchImage, type LiveProvider, type ProviderCallbacks } from './types';

const isFirefox = typeof navigator !== 'undefined' && /firefox/i.test(navigator.userAgent);

export class DecartProvider implements LiveProvider {
  readonly name = 'decart' as const;
  readonly model: ReturnType<typeof models.realtime>;
  private client: ReturnType<typeof createDecartClient>;
  private rt: RealTimeClient | null = null;
  private connecting: Promise<RealTimeClient> | null = null;

  constructor(
    getToken: () => Promise<string>,
    private cb: ProviderCallbacks,
    private opts: { model?: string; fast?: boolean } = {},
  ) {
    this.model = models.realtime((opts.model ?? 'lucy-vton-latest') as 'lucy-vton-latest');
    this.client = createDecartClient({ apiKeyProvider: getToken });
  }

  get isOpen(): boolean {
    return this.rt !== null || this.connecting !== null;
  }

  async prepare(): Promise<void> {
    /* bundled SDK; nothing to fetch */
  }

  async apply(camera: MediaStream, look: Look): Promise<void> {
    // Bytes rather than a URL where possible, so the reference does not depend
    // on Decart being able to read a signed URL. Fall back to the URL itself.
    let image: Blob | string | undefined;
    if (look.outfit?.length) {
      // One reference image per update: stitch the garments into one outfit.
      image = (await composeOutfit(look.outfit))?.image;
    } else {
      const url = look.garment?.imageUrl;
      image = (await fetchImage(url)) ?? url;
    }
    const prompt = decartPrompt(look);
    // With a reference image the prompt is already specific; enhancement tends
    // to drift from the actual garment, so only enhance text-only looks.
    const enhance = !image;

    if (this.connecting) await this.connecting.catch(() => {});
    if (this.rt) {
      await this.rt.set({ prompt, image: image ?? null, enhance });
      return;
    }

    this.cb.onState('connecting');
    this.connecting = this.client.realtime.connect(camera, {
      model: this.model,
      // A mirror: flip the input so left/right match the viewer and text on clothes reads right.
      mirror: true,
      ...(this.opts.fast ? { speed: 'fast' as const } : {}),
      // Firefox's H.264 relies on OpenH264, unreliable on ARM Linux (the Jetson). VP8 is built in.
      ...(isFirefox ? { preferredVideoCodec: 'vp8' as const } : {}),
      onRemoteStream: (out) => this.cb.onOutput(out),
      onCapacityWait: ({ retryAfterMs }) =>
        this.cb.onNotice('info', `Decart is busy, retrying in ${Math.ceil(retryAfterMs / 1000)} s…`),
      initialState: { prompt: { text: prompt, enhance }, ...(image ? { image } : {}) },
    });

    try {
      const rt = await this.connecting;
      this.rt = rt;
      rt.on('connectionChange', this.handleState);
      rt.on('generationTick', this.handleTick);
      rt.on('error', this.handleError);
      rt.on('sessionEnded', ({ reason }) => {
        this.cb.onNotice('error', `Try-on session ended: ${String(reason).replace(/_/g, ' ')}`);
        this.close();
      });
      this.cb.onState(rt.getConnectionState());
    } catch (err) {
      this.cb.onOutput(null);
      this.cb.onState('disconnected');
      throw new Error(describeDecartError(err));
    } finally {
      this.connecting = null;
    }
  }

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
    this.cb.onState('disconnected');
  }

  private handleState = (s: ConnectionState) => {
    this.cb.onState(s);
    if (s === 'disconnected' && this.rt) {
      this.rt = null; // the SDK gave up reconnecting
      this.cb.onOutput(null);
    }
  };

  private handleTick = ({ seconds }: { seconds: number }) => this.cb.onTick(seconds);

  private handleError = (e: DecartSDKError) => this.cb.onNotice('error', describeDecartError(e));
}

function describeDecartError(e: unknown): string {
  const err = e as { code?: string; message?: string };
  switch (err?.code) {
    case 'INVALID_API_KEY':
    case 'TOKEN_EXPIRED':
      return 'Decart rejected the session token. Check DECART_API_KEY on the server.';
    case 'WEB_RTC_ERROR':
      return 'Video connection to Decart failed. Check the network.';
    case 'MODEL_NOT_FOUND':
      return 'The try-on model is unavailable on this Decart account.';
  }
  return err?.message || 'Decart could not start the try-on.';
}
