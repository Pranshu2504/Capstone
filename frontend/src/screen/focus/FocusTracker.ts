/**
 * Targets live try-on at one person. The try-on services dress whoever is in
 * the video they receive, so this sends them only the profile owner's slice of
 * the camera picture (everything else is flat grey), then lays the dressed
 * result back over the untouched camera picture, inside that slice only.
 *
 * Faces are recognised here in the browser. Nothing about bystanders is stored,
 * and their part of the picture is not sent to the try-on service.
 */
import type * as FaceApi from '@vladmandic/face-api';

import { EMPTY, focusOn, track, type Box, type Focus, type Region, type Tracking } from './target';

const MODELS = '/face-models';
const FPS = 24;
const SCAN_PAUSE_MS = 120;
const GREY = '#808080';

let library: Promise<typeof FaceApi> | null = null;

function loadLibrary(): Promise<typeof FaceApi> {
  library ??= (async () => {
    const faceapi = await import('@vladmandic/face-api');
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODELS),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODELS),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODELS),
    ]);
    return faceapi;
  })().catch((err) => {
    library = null;
    throw new Error(`Face recognition could not load (${err instanceof Error ? err.message : err}).`);
  });
  return library;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("The profile face photo couldn't be loaded."));
    img.src = src;
  });
}

export class FocusTracker {
  /** What the mirror shows: the camera, with the dressed owner laid over it. */
  readonly view = document.createElement('canvas');
  private input = document.createElement('canvas');
  private patch = document.createElement('canvas');
  private video = document.createElement('video');
  private reference: Float32Array | null = null;
  private referenceId: string | null = null;
  private tracking: Tracking = EMPTY;
  private focus: Focus = { status: 'searching' };
  private region: Region | null = null;
  private output: { video: HTMLVideoElement; mirrored: boolean } | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStream | null = null;
  private painter: ReturnType<typeof setInterval> | undefined;
  private run = 0;
  private starting: { camera: MediaStream; done: Promise<MediaStream> } | null = null;
  private lockedAt = 0;

  constructor(private onStatus: (status: Focus['status']) => void) {}

  get running(): boolean {
    return this.stream !== null;
  }

  /** Milliseconds since the owner was last targeted. */
  get lostFor(): number {
    return this.running && this.focus.status !== 'locked' ? Date.now() - this.lockedAt : 0;
  }

  /** Learns the owner's face. `id` changes only when the profile photo does. */
  async setProfile(id: string, url: string): Promise<void> {
    if (id === this.referenceId) return;
    const faceapi = await loadLibrary();
    const photo = await loadImage(url);
    const detect = (inputSize: number) =>
      faceapi
        .detectAllFaces(photo, new faceapi.TinyFaceDetectorOptions({ inputSize, scoreThreshold: 0.4 }))
        .withFaceLandmarks()
        .withFaceDescriptors();
    // A close-up selfie and a half-length photo need different detector sizes.
    let faces: Awaited<ReturnType<typeof detect>> = [];
    for (const size of [512, 320, 224, 608]) {
      faces = await detect(size);
      if (faces.length) break;
    }
    // Tiny faces far behind don't make the photo ambiguous.
    const largest = Math.max(0, ...faces.map((f) => f.detection.box.width));
    faces = faces.filter((f) => f.detection.box.width > largest / 2);
    if (faces.length !== 1) {
      throw new Error(
        faces.length
          ? 'Your face photo has more than one face. Add a photo of only you in the app.'
          : "No face found in your face photo. Add a clear, front-facing one in the app.",
      );
    }
    this.reference = faces[0].descriptor;
    this.referenceId = id;
    this.tracking = EMPTY;
  }

  /** Starts watching the camera; returns the owner-only video to dress. */
  start(camera: MediaStream): Promise<MediaStream> {
    if (this.stream && this.source === camera) return Promise.resolve(this.stream);
    // Commands arriving close together share one start, so only one loop ever runs.
    if (this.starting?.camera === camera) return this.starting.done;
    this.stop();
    const done = this.open(camera, this.run).finally(() => {
      if (this.starting?.done === done) this.starting = null;
    });
    this.starting = { camera, done };
    return done;
  }

  private async open(camera: MediaStream, run: number): Promise<MediaStream> {
    const stopped = () => {
      if (run !== this.run) throw new Error('Try-on was cancelled.');
    };
    const faceapi = await loadLibrary();
    stopped();
    this.source = camera;
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.srcObject = camera;
    await this.video.play();
    stopped();
    const w = this.video.videoWidth || 640;
    const h = this.video.videoHeight || 480;
    for (const c of [this.view, this.input, this.patch]) {
      c.width = w;
      c.height = h;
      // Firefox refuses captureStream() on a canvas that has no context yet.
      c.getContext('2d')!.clearRect(0, 0, w, h);
    }
    this.tracking = EMPTY;
    this.focus = { status: 'searching' };
    this.region = null;
    this.lockedAt = Date.now();
    this.paint();
    this.painter = setInterval(() => this.paint(), 1000 / FPS);
    this.stream = this.input.captureStream(FPS);
    void this.scan(faceapi, ++this.run);
    return this.stream;
  }

  /** Resolves once the owner is targeted, or false after `ms`. */
  async waitForOwner(ms: number): Promise<boolean> {
    const until = Date.now() + ms;
    while (this.running && Date.now() < until) {
      if (this.focus.status === 'locked') return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  }

  setOutput(video: HTMLVideoElement | null, mirrored: boolean): void {
    this.output = video ? { video, mirrored } : null;
  }

  stop(): void {
    this.run++;
    this.starting = null;
    clearInterval(this.painter);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.source = null;
    this.video.srcObject = null;
    this.output = null;
  }

  private async scan(faceapi: typeof FaceApi, run: number): Promise<void> {
    const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 608, scoreThreshold: 0.45 });
    while (run === this.run && this.reference) {
      try {
        const faces = await faceapi.detectAllFaces(this.video, options).withFaceLandmarks().withFaceDescriptors();
        if (run !== this.run) return;
        const found = faces.map((f) => ({
          box: { x: f.detection.box.x, y: f.detection.box.y, w: f.detection.box.width, h: f.detection.box.height },
          distance: faceapi.euclideanDistance(f.descriptor, this.reference!),
        }));
        this.tracking = track(this.tracking, found, Date.now());
        const next = focusOn(this.tracking, this.input.width, this.input.height);
        if (next.status === 'locked') this.lockedAt = Date.now();
        if (next.status !== this.focus.status) this.onStatus(next.status);
        this.focus = next;
      } catch (err) {
        console.warn('[focus] scan failed', err);
        // Never keep dressing on stale information.
        this.focus = { status: 'searching' };
      }
      await new Promise((r) => setTimeout(r, SCAN_PAUSE_MS));
    }
  }

  /** Eases the slice towards its target so it doesn't jitter with each scan. */
  private eased(): Region | null {
    if (this.focus.status !== 'locked') return (this.region = null);
    const to = this.focus.region;
    const from = this.region?.rect ?? to.rect;
    const mix = (a: number, b: number) => a + (b - a) * 0.35;
    // Borders that move inwards (towards a bystander's removal) apply at once.
    const left = to.rect.x > from.x ? to.rect.x : mix(from.x, to.rect.x);
    const fromRight = from.x + from.w;
    const toRight = to.rect.x + to.rect.w;
    const right = toRight < fromRight ? toRight : mix(fromRight, toRight);
    return (this.region = { rect: { x: left, y: 0, w: right - left, h: to.rect.h }, holes: to.holes });
  }

  private paint(): void {
    if (this.video.readyState < 2) return;
    const region = this.eased();
    const { width: w, height: h } = this.input;

    const send = this.input.getContext('2d')!;
    send.fillStyle = GREY;
    send.fillRect(0, 0, w, h);
    if (region) {
      const r = region.rect;
      send.drawImage(this.video, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
      for (const hole of region.holes) send.fillRect(hole.x, hole.y, hole.w, hole.h);
    }

    const show = this.view.getContext('2d')!;
    show.drawImage(this.video, 0, 0, w, h);
    const out = this.output;
    if (region && out && out.video.readyState >= 2 && out.video.videoWidth) this.overlay(show, out, region);
  }

  /** Lays the dressed output over the owner's slice, feathered at shared borders. */
  private overlay(show: CanvasRenderingContext2D, out: { video: HTMLVideoElement; mirrored: boolean }, region: Region) {
    const { width: w, height: h } = this.patch;
    const ctx = this.patch.getContext('2d')!;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, w, h);

    // The service may answer in another shape: treat it as a centred crop of what was sent.
    const scale = Math.max(out.video.videoWidth / w, out.video.videoHeight / h);
    const dw = out.video.videoWidth / scale;
    const dh = out.video.videoHeight / scale;
    ctx.save();
    if (out.mirrored) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(out.video, (w - dw) / 2, (h - dh) / 2, dw, dh);
    ctx.restore();

    const r = region.rect;
    const feather = Math.min(r.w * 0.08, 24);
    const mask = ctx.createLinearGradient(r.x, 0, r.x + r.w, 0);
    const stop = feather / r.w;
    mask.addColorStop(0, r.x > 0 ? 'rgba(0,0,0,0)' : '#000');
    mask.addColorStop(stop, '#000');
    mask.addColorStop(1 - stop, '#000');
    mask.addColorStop(1, r.x + r.w < w ? 'rgba(0,0,0,0)' : '#000');
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = mask;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000';
    for (const hole of region.holes) ctx.fillRect(hole.x, hole.y, hole.w, hole.h);

    show.drawImage(this.patch, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
  }
}

export type { Box };
