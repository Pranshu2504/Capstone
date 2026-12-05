/**
 * The mirror display. Runs fullscreen on the monitor (Firefox kiosk on the
 * Jetson) and does exactly what the paired phone tells it to.
 *
 * It opens straight onto the mirror, camera on; no phone is needed for that.
 * Three views, all over the live camera (the mirror itself):
 *   idle    home: clock, weather, today's reminders, headlines, pairing
 *   mirror  ready to dress: the linked wardrobe along the bottom
 *   tryon   a live try-on session is running
 *
 * URL options (all optional):
 *   ?api=https://…      backend base URL (default VITE_API_URL)
 *   ?app=https://…      phone app URL encoded in the pairing QR (default this origin)
 *   ?name=Hall%20Mirror shown to phones
 *   ?autostop=3         minutes without a command before a try-on session is closed
 *                       (off for iKawn unless given; default 3 for Decart)
 *   ?sleep=10           minutes without a command before the mirror goes back to home
 *   ?start=home         open on the home dashboard instead of the mirror (/screensaver does this too)
 *   ?camera=off         no camera on the home view (it still starts for the mirror); opens on home
 *   ?fast=1             Decart fast mode (lower latency, 2× price)
 *   ?provider=decart    force one live try-on provider instead of the server's primary
 *   ?lat=…&lon=…&city=… weather location (default: worked out by the server from the screen's IP)
 *   ?country=IN         headlines for this country (default: from the screen's IP)
 *   ?news=off           no headlines
 *   ?buffer=off         ask the browser to show try-on video without holding it back (experimental)
 *   ?glass=lite         flat panels instead of frosted blur (for a GPU that struggles)
 *
 * Keys, if a keyboard is attached: M mirror · I idle · F fullscreen · R R reset pairing.
 */
import { useCallback, useEffect, useRef, useState, type ComponentType, type CSSProperties } from 'react';
import QRCode from 'qrcode';

import type { Garment, MirrorCommand, ScreenState, SnapshotReply, TryOnProvider } from '@/mirror/protocol';

import {
  AwayIcon,
  BagIcon,
  BottomIcon,
  CalendarIcon,
  ChatIcon,
  CheckIcon,
  ChevronLeft,
  ChevronRight,
  DressIcon,
  HangerIcon,
  JacketIcon,
  LeafIcon,
  PhoneIcon,
  ShoeIcon,
  TopIcon,
  UmbrellaIcon,
  WasherIcon,
  WeatherIcon,
} from './icons';
import { useCutout } from './cutout';
import { diag, setDiagSink } from './diag';
import { keep, type Kept } from './kept';
import {
  localDate,
  photoUrl,
  useAmbient,
  useNews,
  useScreenData,
  type Ambient,
  type Headline,
  type ScreenData,
  type WardrobeEntry,
} from './data';
import { useLivePicture } from './livePicture';
import { useOutputFit } from './outputFit';
import { lookLabel, orderOutfit, slotFor, type Look } from './prompts';
import { DecartProvider } from './providers/decart';
import { IkawnProvider } from './providers/ikawn';
import { publicText, SIGN_IN_FOR_LIVE, TRYON_DID_NOT_START, TRYON_UNAVAILABLE } from './providers/messages';
import type { LiveProvider, ProviderCallbacks } from './providers/types';
import { now as clockNow, hourAt, inZone, setZone, startClockSync } from './clock';
import { epoch, ScreenRelay, screenKey, type IncomingCommand, type RelayInfo } from './relay';
import { describeCameraError, TryOnEngine } from './tryon';

const params = new URLSearchParams(window.location.search);
const API_BASE = (
  params.get('api') ??
  (import.meta.env?.VITE_API_URL as string | undefined) ??
  'http://localhost:4000'
).replace(/\/+$/, '');
const APP_URL = (params.get('app') ?? window.location.origin).replace(/\/+$/, '');
const SCREEN_NAME = params.get('name') ?? 'ZORA Mirror';
const AUTOSTOP_PARAM = params.get('autostop');
/**
 * When a session nobody is using closes. Every provider bills per second, so
 * a look left on with no command from the phone for 2 minutes is paused.
 */
const autostopAt = (_provider: TryOnProvider | null): number =>
  Date.now() + Math.max(0.5, Number(AUTOSTOP_PARAM ?? 2) || 2) * 60_000;
const FORCED_PROVIDER = params.get('provider') as TryOnProvider | null;
const SLEEP_MS = Math.max(1, Number(params.get('sleep') ?? 10)) * 60_000;
const FAST = params.get('fast') === '1';
/** The longest the loader waits for a dressed picture. Not a limit on a try-on that is showing. */
const NO_PICTURE_MS = 60_000;
/** How long every phone must be gone before the screensaver: long enough to ride out a Wi-Fi blip. */
const PHONE_GONE_MS = 15_000;
const LOCATION = { lat: params.get('lat'), lon: params.get('lon'), city: params.get('city') };
const LITE = params.get('glass') === 'lite';
const HOME_CAMERA = params.get('camera') !== 'off';
const NEWS = params.get('news') !== 'off';
const COUNTRY = /^[A-Za-z]{2}$/.test(params.get('country') ?? '') ? params.get('country')!.toUpperCase() : null;

type Mode = 'home' | 'mirror';
/** Where the screen opens, and returns to when left alone. */
const SCREENSAVER = /^\/screensaver\/?$/.test(window.location.pathname);
const START: Mode = SCREENSAVER || params.get('start') === 'home' || !HOME_CAMERA ? 'home' : 'mirror';

const INITIAL: ScreenState = {
  view: START === 'mirror' ? 'mirror' : 'idle',
  camera: 'off',
  session: 'off',
  garment: null,
  prompt: null,
  outfit: null,
  message: null,
  tryonEnabled: false,
  provider: null,
  sessionSeconds: 0,
  autoStopAt: null,
  updatedAt: Date.now(),
};

setDiagSink((line) => {
  void fetch(`${API_BASE}/api/mirror/log`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ screenKey: screenKey(), line }),
  }).catch(() => {});
});

async function fetchToken(): Promise<string> {
  const res = await fetch(`${API_BASE}/api/mirror/decart-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ screenKey: screenKey(), epoch: epoch() }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.warn('[decart] token refused:', res.status, body.error);
    throw new Error(TRYON_UNAVAILABLE);
  }
  return body.apiKey as string;
}

/** Our backend creates the iKawn session with the account key and returns iKawn's response as is. */
async function createIkawnSession(req: { capability: string; queue?: boolean; idempotencyKey: string }) {
  const res = await fetch(`${API_BASE}/api/mirror/ikawn-session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ screenKey: screenKey(), epoch: epoch(), ...req }),
    cache: 'no-store',
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.warn('[ikawn] session refused:', res.status, body.error);
    throw new Error(TRYON_UNAVAILABLE);
  }
  return body;
}

/** /uploads/… garment photos live on our backend; make them absolute for this screen. */
function resolveImage(url: string | undefined): string | undefined {
  return url?.startsWith('/') ? `${API_BASE}${url}` : url;
}
function withResolvedImage<T extends { imageUrl?: string }>(g: T): T {
  return g.imageUrl ? { ...g, imageUrl: resolveImage(g.imageUrl) } : g;
}

interface MirrorConfig {
  model: string;
  primary: TryOnProvider | null;
  fallback: TryOnProvider | null;
}

/** The frame as shown, or only `crop` of it (the picture inside a padded output). */
function captureFrame(
  video: HTMLVideoElement,
  mirrored: boolean,
  crop?: { x: number; y: number; w: number; h: number },
): string {
  const src = crop ?? { x: 0, y: 0, w: video.videoWidth || 1280, h: video.videoHeight || 720 };
  const scale = Math.min(1, 1280 / src.w);
  const w = Math.round(src.w * scale);
  const h = Math.round(src.h * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  if (mirrored) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, src.x, src.y, src.w, src.h, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.85);
}

// ── Small hooks ─────────────────────────────────────────────────────────────

function useClock(): Date {
  const [time, setTime] = useState(clockNow);
  useEffect(() => {
    const t = setInterval(() => setTime(clockNow()), 1000);
    return () => clearInterval(t);
  }, []);
  return time;
}

// ── App ─────────────────────────────────────────────────────────────────────

export default function ScreenApp() {
  const [state, setState] = useState<ScreenState>(INITIAL);
  const [relayInfo, setRelayInfo] = useState<RelayInfo>({
    status: 'connecting',
    code: null,
    screenId: null,
    controllers: [],
  });
  const [config, setConfig] = useState<MirrorConfig | null>(null);
  const [output, setOutput] = useState<MediaStream | null>(null);
  const [camera, setCamera] = useState<MediaStream | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  /** Garments in the current look, for the on-screen tray (kept local: photos can be large data URLs). */
  const [wearing, setWearing] = useState<Garment[]>([]);
  /** Bumped when the relay says this screen's account data changed. */
  const [dataTick, setDataTick] = useState(0);
  const data = useScreenData(API_BASE, dataTick);
  const dataRef = useRef(data);
  dataRef.current = data;
  const ambient = useAmbient(API_BASE, LOCATION);
  // Internet time, in the timezone of where the mirror is: the Jetson's own clock drifts.
  useEffect(() => startClockSync(API_BASE), []);
  useEffect(() => setZone(ambient?.timezone), [ambient?.timezone]);
  const news = useNews(API_BASE, COUNTRY, NEWS);
  /** The try-on service has us in a queue behind other people. */
  const [queued, setQueued] = useState(false);
  /** A new look going on over one already showing: what to say until it has had time to appear. */
  const [swapping, setSwapping] = useState<string | null>(null);
  const swapTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Home (dashboard) or mirror (ready to dress); a running session is always the try-on view. */
  const modeRef = useRef<Mode>(START);

  const [kept, setKept] = useState<Kept[]>([]);
  const keptRef = useRef(kept);
  keptRef.current = kept;
  const [comparing, setComparing] = useState(false);
  const wearingRef = useRef<Garment[]>([]);

  const camRef = useRef<HTMLVideoElement>(null);
  const outRef = useRef<HTMLVideoElement>(null);
  const relayRef = useRef<ScreenRelay | null>(null);
  const engineRef = useRef<TryOnEngine | null>(null);
  const lastCommandAt = useRef(Date.now());
  const stateRef = useRef(state);
  stateRef.current = state;

  const patch = useCallback((p: Partial<ScreenState>) => {
    setState((s) => {
      const next = { ...s, ...p, updatedAt: Date.now() };
      next.view = next.session !== 'off' ? 'tryon' : modeRef.current === 'mirror' ? 'mirror' : 'idle';
      return next;
    });
  }, []);

  const setMode = useCallback(
    (mode: Mode) => {
      modeRef.current = mode;
      patch({});
    },
    [patch],
  );

  const notify = useCallback(
    (kind: 'error' | 'info', text: string) => patch({ message: { kind, text: publicText(text) } }),
    [patch],
  );

  // Server config: which try-on providers are set up. Retries while Render wakes.
  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const r = await fetch(`${API_BASE}/api/mirror/config`);
        const j = await r.json();
        if (stop) return;
        setConfig({ model: j.model, primary: j.primary ?? null, fallback: j.fallback ?? null });
        patch({ tryonEnabled: Boolean(j.primary) });
      } catch {
        if (!stop) setTimeout(load, 5000);
      }
    };
    void load();
    return () => {
      stop = true;
    };
  }, [patch]);

  const ensureCamera = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) throw new Error('Still connecting to the server…');
    if (engine.cameraStream?.active) return;
    patch({ camera: 'starting' });
    try {
      setCamera(await engine.startCamera());
      patch({ camera: 'on' });
    } catch (err) {
      patch({ camera: 'error' });
      throw new Error(describeCameraError(err));
    }
  }, [patch]);

  // Engine is created once the server says which providers exist.
  useEffect(() => {
    if (!config) return;
    const cb: ProviderCallbacks = {
      onState: (s) => {
        if (s === 'disconnected') setQueued(false);
        patch({
          session: s === 'disconnected' ? 'off' : s,
          ...(s === 'disconnected' ? { autoStopAt: null } : {}),
        });
      },
      onOutput: setOutput,
      onTick: (seconds) => patch({ sessionSeconds: seconds }),
      onNotice: notify,
      onWaiting: (reason) => setQueued(reason === 'queue'),
    };
    const make = (name: TryOnProvider): LiveProvider =>
      name === 'ikawn'
        ? new IkawnProvider(createIkawnSession, cb)
        : new DecartProvider(fetchToken, cb, { model: config.model, fast: FAST });
    const available = [config.primary, config.fallback].filter((p): p is TryOnProvider => Boolean(p));
    const order = FORCED_PROVIDER && available.includes(FORCED_PROVIDER) ? [FORCED_PROVIDER] : available;

    const engine = new TryOnEngine(order.map(make), {
      onState: cb.onState,
      onProvider: (provider) => patch({ provider }),
      onNotice: notify,
    });
    engine.prepare();
    engineRef.current = engine;
    // Straight on: the screen is a mirror before any phone connects.
    if (HOME_CAMERA) void ensureCamera().catch((err) => console.warn('[screen] camera:', err.message));
    return () => {
      engine.shutdown();
      setCamera(null);
    };
  }, [config, patch, notify, ensureCamera]);

  /** Ends any session and clears the look; the camera stays on unless ?camera=off. */
  const goHome = useCallback((to: Mode = START) => {
    const engine = engineRef.current;
    engine?.close();
    if (!HOME_CAMERA) {
      engine?.stopCamera();
      setCamera(null);
    }
    setWearing([]);
    setKept([]);
    setComparing(false);
    setQueued(false);
    setSwapping(null);
    modeRef.current = to;
    patch({
      ...(HOME_CAMERA ? {} : { camera: 'off' as const }),
      session: 'off',
      garment: null,
      prompt: null,
      autoStopAt: null,
      provider: null,
    });
  }, [patch]);

  const tryOn = useCallback(
    async (look: Look) => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Still connecting to the server…');
      if (!engine.hasProvider) {
        throw new Error(TRYON_UNAVAILABLE);
      }
      // Live try-on is paid: only for a signed-in account paired with this mirror (the server checks too).
      if (!dataRef.current?.linked || !dataRef.current.user?.signedIn) throw new Error(SIGN_IN_FOR_LIVE);
      setComparing(false);
      modeRef.current = 'mirror';
      await ensureCamera();
      const warnings = (look.outfit ?? (look.garment ? [look.garment] : [])).map((g) => g.warning).filter(Boolean);
      const next = look.outfit ? orderOutfit(look.outfit) : look.garment ? [look.garment] : [];
      const before = wearingRef.current;
      setWearing(next);
      // Already dressed: the old look stays up until the new one is drawn, with a quiet note.
      const swap = showingOutputRef.current;
      clearTimeout(swapTimer.current);
      setSwapping(swap ? dressingLines(next)[0] : null);
      patch({
        garment: look.garment,
        // The chip shows a garment's photo; for an outfit or free text, its label.
        prompt: look.garment ? null : lookLabel(look),
        message: warnings.length ? { kind: 'info', text: warnings.join(' · ') } : null,
        autoStopAt: autostopAt(stateRef.current.provider ?? config?.primary ?? null),
      });
      diag('pick:', next.length, 'garment(s), with photo:', next.filter((g) => g.imageUrl).length, navigator.userAgent.replace(/^Mozilla\/5\.0 /, '').slice(0, 150));
      try {
        await engine.apply(look);
        diag('accepted by provider');
        // Accepted is not yet drawn: give the new frames a moment before the note goes.
        if (swap) swapTimer.current = setTimeout(() => setSwapping(null), 2500);
      } catch (err) {
        setSwapping(null);
        diag('pick failed:', err);
        // A refused change leaves the session, and the old look, running: say so.
        if (engine.sessionOpen) setWearing(before);
        else {
          setWearing([]);
          patch({ session: 'off', autoStopAt: null });
        }
        throw err;
      }
    },
    [config, ensureCamera, patch],
  );

  // Download and prepare the wardrobe's photos ahead of time, so a pick goes out at once.
  useEffect(() => {
    const urls = (data?.wardrobe ?? []).map((w) => photoUrl(w.image, API_BASE)).filter((u): u is string => Boolean(u));
    if (config && urls.length) return engineRef.current?.preload(urls);
  }, [config, data?.wardrobe]);

  // The try-on output only replaces the camera once it shows a real, moving picture.
  const outputLive = useLivePicture(outRef.current, output);
  const live = state.session !== 'off';
  const showingOutput = outputLive && live && state.session !== 'reconnecting';
  const showingOutputRef = useRef(showingOutput);
  // iKawn pads its frame to keep the camera's shape: line its picture up with the camera's.
  const outputStyle = useOutputFit(camRef.current, outRef.current, output, state.provider === 'ikawn');
  showingOutputRef.current = showingOutput;

  // A session that never shows a picture must not load for ever, or bill unseen.
  // Time spent waiting in the provider's queue does not count.
  const waitingForPicture = live && !showingOutput && !queued;
  useEffect(() => {
    if (!waitingForPicture) return;
    const t = setTimeout(() => {
      const v = outRef.current;
      const track = (v?.srcObject as MediaStream | null)?.getVideoTracks()[0];
      diag(
        `no picture after ${NO_PICTURE_MS / 1000} s;`,
        v?.srcObject ? `video ${v.videoWidth}x${v.videoHeight} ready=${v.readyState} time=${v.currentTime.toFixed(1)} paused=${v.paused}` : 'no output stream',
        track ? `track ${track.readyState} muted=${track.muted}` : '',
      );
      engineRef.current?.close();
      setWearing([]);
      setSwapping(null);
      patch({ session: 'off', garment: null, prompt: null, autoStopAt: null });
      notify('error', TRYON_DID_NOT_START);
    }, NO_PICTURE_MS);
    return () => clearTimeout(t);
  // Counted afresh once connected: starting a session can itself take half a minute.
  }, [waitingForPicture, state.session, patch, notify]);

  /** The current frame as it appears on the mirror. */
  const grab = useCallback((): string => {
    const useOut = Boolean(showingOutputRef.current && outRef.current?.videoWidth);
    const video = useOut ? outRef.current : camRef.current;
    if (!video?.videoWidth) throw new Error('Nothing on screen to capture. Start the mirror first.');
    // Mirrored on screen with CSS (camera, iKawn) must be flipped in the capture too;
    // Decart's output arrives already mirrored.
    const flip = useOut ? stateRef.current.provider !== 'decart' : true;
    // iKawn pads its frame to the camera's shape: keep the picture, drop the bars.
    const cam = camRef.current;
    if (useOut && stateRef.current.provider === 'ikawn' && cam?.videoWidth && cam.videoHeight) {
      const k = Math.min(video.videoWidth / cam.videoWidth, video.videoHeight / cam.videoHeight);
      const w = cam.videoWidth * k;
      const h = cam.videoHeight * k;
      return captureFrame(video, flip, { x: (video.videoWidth - w) / 2, y: (video.videoHeight - h) / 2, w, h });
    }
    return captureFrame(video, flip);
  }, []);

  const handleCommand = useCallback(
    async (cmd: MirrorCommand): Promise<unknown> => {
      lastCommandAt.current = Date.now();
      if (stateRef.current.session !== 'off') {
        patch({ autoStopAt: autostopAt(stateRef.current.provider) });
      }

      switch (cmd.action) {
        case 'session.start':
        case 'view':
          if (cmd.action === 'view' && cmd.view === 'idle') return goHome('home');
          engineRef.current?.close();
          setWearing([]);
          setMode('mirror');
          patch({ garment: null, prompt: null });
          await ensureCamera();
          return;
        case 'session.stop':
          return goHome();
        case 'tryon.garment':
          return tryOn({ garment: withResolvedImage(cmd.garment), ...(cmd.prompt ? { text: cmd.prompt } : {}) });
        case 'tryon.outfit':
          return tryOn({
            garment: null,
            outfit: cmd.garments.map(withResolvedImage),
            ...(cmd.prompt ? { text: cmd.prompt } : {}),
          });
        case 'tryon.prompt':
          return tryOn({ garment: null, text: cmd.prompt });
        case 'tryon.clear':
          engineRef.current?.close();
          setWearing([]);
          patch({ garment: null, prompt: null, autoStopAt: null });
          return;
        case 'outfit.show':
          patch({ outfit: { ...cmd.outfit, items: cmd.outfit.items.map(withResolvedImage) } });
          return;
        case 'outfit.hide':
          patch({ outfit: null });
          return;
        case 'snapshot':
          return { image: grab() } satisfies SnapshotReply;
        case 'compare.keep': {
          const image = grab();
          const label = cmd.label?.trim() || wearingRef.current.map((g) => g.name).join(' + ') || `Look ${keptRef.current.length + 1}`;
          const next = keep(keptRef.current, { image, label });
          keptRef.current = next;
          setKept(next);
          patch({ message: { kind: 'info', text: next.length < 2 ? `Kept ${label}. Try another look, keep it, then compare.` : `Kept ${label}. Ready to compare.` } });
          return { kept: next.length };
        }
        case 'compare.show':
          if (keptRef.current.length < 2) throw new Error('Keep two looks first, then compare them.');
          setComparing(true);
          return;
        case 'compare.hide':
          setComparing(false);
          return;
        case 'pairing.reset':
          setTimeout(() => relayRef.current?.resetPairing(), 300);
          return;
      }
    },
    [ensureCamera, goHome, grab, patch, setMode, tryOn],
  );

  const handleRef = useRef(handleCommand);
  handleRef.current = handleCommand;

  // Relay connection — once.
  useEffect(() => {
    const relay = new ScreenRelay(
      API_BASE,
      SCREEN_NAME,
      setRelayInfo,
      async ({ from, reqId, command }: IncomingCommand) => {
        try {
          const data = await handleRef.current(command);
          relay.reply(from, reqId, true, data === undefined ? {} : { data });
        } catch (err) {
          const error = publicText(err instanceof Error ? err.message : String(err));
          relay.reply(from, reqId, false, { error });
          notify('error', error);
        }
      },
      () => setDataTick((t) => t + 1),
    );
    relayRef.current = relay;
    relay.start();
    return () => relay.stop();
  }, [notify]);

  wearingRef.current = wearing;
  useEffect(() => {
    patch({ compare: { labels: kept.map((k) => k.label), showing: comparing } });
  }, [kept, comparing, patch]);

  // Publish every state change to the phones.
  useEffect(() => {
    relayRef.current?.publishState(state);
  }, [state]);

  // The last phone left: end any try-on and put up the screensaver. A phone
  // coming back brings the mirror back.
  const [asleep, setAsleep] = useState(false);
  const hadPhone = useRef(false);
  const phones = relayInfo.controllers.length;
  useEffect(() => {
    // While the screen's own link is down it can't tell who is there.
    if (relayInfo.status !== 'online') return;
    if (phones) {
      hadPhone.current = true;
      if (!asleep) return;
      setAsleep(false);
      lastCommandAt.current = Date.now();
      if (START === 'mirror' && modeRef.current === 'home') {
        setMode('mirror');
        void ensureCamera().catch((err) => console.warn('[screen] camera:', err.message));
      }
      return;
    }
    if (!hadPhone.current) return;
    const t = setTimeout(() => {
      if (engineRef.current?.sessionOpen) diag('phone gone: closing the try-on');
      hadPhone.current = false;
      goHome('home');
      patch({ outfit: null, message: null });
      setAsleep(true);
    }, PHONE_GONE_MS);
    return () => clearTimeout(t);
  }, [relayInfo.status, phones, asleep, ensureCamera, goHome, patch, setMode]);

  // Billing guard + sleep timer.
  useEffect(() => {
    const t = setInterval(() => {
      const s = stateRef.current;
      if (s.autoStopAt && Date.now() > s.autoStopAt && engineRef.current?.sessionOpen) {
        engineRef.current.close();
        setWearing([]);
        patch({ garment: null, prompt: null, autoStopAt: null });
        notify('info', 'Try-on paused. Pick a garment to continue.');
      }
      if (s.view !== 'idle' && Date.now() - lastCommandAt.current > SLEEP_MS) {
        lastCommandAt.current = Date.now();
        goHome();
      }
    }, 2000);
    // A closed or hidden page must not keep a billed session streaming.
    const stop = () => {
      if (engineRef.current?.sessionOpen) goHome();
    };
    const onHidden = () => document.visibilityState === 'hidden' && stop();
    window.addEventListener('pagehide', stop);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      clearInterval(t);
      window.removeEventListener('pagehide', stop);
      document.removeEventListener('visibilitychange', onHidden);
    };
  }, [goHome, notify, patch]);

  // Messages fade after a while.
  useEffect(() => {
    if (!state.message) return;
    const t = setTimeout(() => patch({ message: null }), 8000);
    return () => clearTimeout(t);
  }, [state.message, patch]);

  // Attach streams to <video> elements.
  useEffect(() => {
    if (camRef.current) camRef.current.srcObject = camera;
  }, [camera]);
  useEffect(() => {
    if (outRef.current) outRef.current.srcObject = output;
  }, [output]);

  // Pairing QR.
  const pairUrl = relayInfo.code ? `${APP_URL}/?pair=${relayInfo.code}` : null;
  useEffect(() => {
    if (!pairUrl) return setQr(null);
    QRCode.toDataURL(pairUrl, { margin: 1, width: 440, color: { dark: '#0b0b0f', light: '#ffffff' } })
      .then(setQr)
      .catch(() => setQr(null));
  }, [pairUrl]);

  // Keyboard shortcuts for whoever sets the kiosk up.
  useEffect(() => {
    let lastR = 0;
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'f') {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void document.documentElement.requestFullscreen().catch(() => {});
      } else if (k === 'm') {
        void handleRef.current({ action: 'view', view: 'mirror' }).catch((err) => notify('error', String(err.message ?? err)));
      } else if (k === 'i') {
        void handleRef.current({ action: 'view', view: 'idle' });
      } else if (k === 'r') {
        if (Date.now() - lastR < 3000) relayRef.current?.resetPairing();
        else notify('info', 'Press R again to reset pairing.');
        lastR = Date.now();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [notify]);

  const home = state.view === 'idle';
  const cameraOn = Boolean(camera) && state.camera === 'on';

  const linked = Boolean(data?.linked);
  const firstName = data?.user?.name?.split(/\s+/)[0];
  // A look pushed from the phone wins; otherwise today's saved look from the database.
  const todayLook: OutfitView | null = state.outfit
    ? { headline: state.outfit.headline, subhead: state.outfit.subhead ?? null, items: state.outfit.items.map((it) => ({ name: it.name, image: it.imageUrl ?? null })) }
    : data?.todayOutfit
      ? { headline: data.todayOutfit.headline, subhead: data.todayOutfit.subhead, items: data.todayOutfit.items }
      : null;
  const reminders = home ? buildReminders(data, ambient) : [];
  const phoneConnected = relayInfo.controllers.length > 0;
  const saver = home && (SCREENSAVER || asleep);

  return (
    <div className={`screen view-${state.view}${LITE ? ' lite' : ''}${cameraOn ? ' has-camera' : ''}${saver ? ' saver-on' : ''}`}>
      {/* The camera stays up underneath; the dressed picture fades in over it once it is real. */}
      <video ref={camRef} className={`feed cam ${cameraOn ? 'on' : ''}`} autoPlay playsInline muted />
      <video
        ref={outRef}
        className={`feed out ${showingOutput ? 'on' : ''} ${state.provider === 'decart' ? '' : 'flip'}`}
        style={outputStyle}
        autoPlay
        playsInline
        muted
      />
      {!cameraOn && <Backdrop />}
      <div className="scrim" />

      {saver && <Screensaver ambient={ambient} greeting={greetingFor(firstName)} />}
      {/* After a disconnect a different phone may want in: keep the code within reach. */}
      {saver && !SCREENSAVER && !phoneConnected && relayInfo.status === 'online' && relayInfo.code && (
        <div className="pair-mini saver-pair">
          <PairingPanel code={relayInfo.code} qr={qr} />
        </div>
      )}

      <div className="stage">
        <div className="col-left">
          <ClockCard compact={!home} ambient={ambient} greeting={home ? greetingFor(firstName) : null} />
          {!home && linked && data && <CategoryRail data={data} wearing={wearing} />}
          {!home && !linked && live && <SlotRail wearing={wearing} />}
        </div>

        <div className="col-right">
          <ConnectionChip info={relayInfo} />
          {!home && <StatusPill state={state} />}
          {!home && linked && data && <PlannerCard data={data} />}
          {live && <TryingOnCard wearing={wearing} prompt={state.prompt} />}
        </div>

        {home && (
          <div className="dock">
            {!phoneConnected && relayInfo.status === 'online' && relayInfo.code ? (
              <PairingPanel code={relayInfo.code} qr={qr} />
            ) : todayLook ? (
              <LookCard look={todayLook} />
            ) : null}
            {(reminders.length > 0 || news.length > 0) && (
              <div className="dock-row">
                {reminders.length > 0 && <TodayPane reminders={reminders} />}
                {news.length > 0 && <NewsPane items={news} />}
              </div>
            )}
          </div>
        )}

        {!home && (
          <>
            {live && !showingOutput && (
              <DressingLoader wearing={wearing} queued={queued} reconnecting={state.session === 'reconnecting'} />
            )}
            {live && showingOutput && swapping && (
              <div className="loader dressing glass" role="status" aria-live="polite">
                <span className="ring" />
                <span className="loader-line" key={swapping}>
                  {swapping}
                </span>
              </div>
            )}
            {!live && (state.camera === 'starting' || (state.camera === 'off' && HOME_CAMERA)) && <Loader label="Starting camera…" />}
            {!live && state.camera === 'error' && (
              <div className="notice glass">The camera isn't on. Check that the webcam is plugged in, then reload this page.</div>
            )}
            <footer className="bottom">
              {linked && data?.wardrobe?.length ? (
                <WardrobeCarousel data={data} wearing={wearing} />
              ) : (
                live && wearing.length > 0 && <WearingTray wearing={wearing} />
              )}
              {!live && !phoneConnected && relayInfo.status === 'online' && relayInfo.code ? (
                <div className="pair-mini">
                  <PairingPanel code={relayInfo.code} qr={qr} />
                </div>
              ) : (
                <HintBar live={live} linked={linked} />
              )}
            </footer>
          </>
        )}

        {comparing && kept.length === 2 && (
          <div className="compare" role="img" aria-label={`Comparing ${kept[0].label} and ${kept[1].label}`}>
            {kept.map((k) => (
              <figure key={k.label}>
                <img src={k.image} alt="" />
                <figcaption className="glass">{k.label}</figcaption>
              </figure>
            ))}
          </div>
        )}

        {state.message && (
          <div className={`toast glass ${state.message.kind}`} role="status">
            <span className="toast-bar" />
            {state.message.text}
          </div>
        )}
      </div>
    </div>
  );
}


// ── Pieces ──────────────────────────────────────────────────────────────────

/** A garment photo floating on the glass: its white studio backdrop is cut away. */
function GarmentImage({ src }: { src: string }) {
  const out = useCutout(src);
  if (!out.src) return null;
  return <img className={out.cut ? 'cut' : 'boxed'} src={out.src} alt="" />;
}

interface OutfitView {
  headline: string;
  subhead: string | null;
  items: { name: string; image: string | null }[];
}

/** Only when there is no camera: something quiet for the glass to sit on. */
function Backdrop() {
  return <div className="backdrop" aria-hidden="true" />;
}

function formatClock(now: Date): { time: string; period?: string } {
  // The locale's 12/24-hour style, the mirror's timezone; "am/pm" small so it never wraps.
  const parts = new Intl.DateTimeFormat([], inZone({ hour: '2-digit', minute: '2-digit' })).formatToParts(now);
  const time = parts
    .filter((p) => p.type === 'hour' || p.type === 'minute' || (p.type === 'literal' && p.value.trim() === ':'))
    .map((p) => p.value)
    .join('');
  return { time, period: parts.find((p) => p.type === 'dayPeriod')?.value };
}

/**
 * /screensaver: the time, large and centred under the ZORA wordmark, over dark
 * glass. It drifts a few pixels each minute so nothing burns into the panel; a
 * hairline under the time fills with the passing minute.
 */
function Screensaver({ ambient, greeting }: { ambient: Ambient | null; greeting: string | null }) {
  const now = useClock();
  const { time, period } = formatClock(now);
  const date = now.toLocaleDateString([], inZone({ weekday: 'long', day: 'numeric', month: 'long' }));
  const minute = now.getMinutes();
  const second = now.getSeconds();
  const drift = { '--dx': ((minute * 7) % 13) - 6, '--dy': ((minute * 5) % 11) - 5 } as CSSProperties;
  return (
    <div className="saver" style={drift}>
      <div className="saver-mark">ZORA</div>
      <div className="saver-center">
        {greeting && <div className="saver-greeting">{greeting}</div>}
        <div className="saver-time">
          {time}
          {period && <span className="saver-period">{period}</span>}
        </div>
        <div className="saver-rule" aria-hidden>
          <span className={second === 0 ? 'reset' : undefined} style={{ transform: `scaleX(${second / 60})` }} />
        </div>
        <div className="saver-date">{date}</div>
        {ambient && (
          <div className="saver-weather">
            <WeatherIcon code={ambient.code} />
            <span>
              {ambient.temperature}°, {ambient.label.toLowerCase()}
              {ambient.city ? ` in ${ambient.city}` : ''}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function ClockCard({ compact, ambient, greeting }: { compact: boolean; ambient: Ambient | null; greeting: string | null }) {
  const now = useClock();
  const { time, period } = formatClock(now);
  const date = now.toLocaleDateString([], inZone({ weekday: 'long', day: 'numeric', month: 'long' }));
  return (
    <section className={`clock-card glass${compact ? ' compact' : ''}`}>
      {greeting && <div className="greeting">{greeting}</div>}
      <div className="time">
        {time}
        {period && <span className="period">{period}</span>}
      </div>
      <div className="date">{date}</div>
      {ambient && (
        <div className="weather-block">
          <div className="weather">
            <WeatherIcon code={ambient.code} />
            <span className="temp">{ambient.temperature}°</span>
            <span className="hilo">
              {ambient.high}° / {ambient.low}°
            </span>
          </div>
          <div className="weather-label">
            {ambient.label}
            {ambient.city ? ` in ${ambient.city}` : ''}
          </div>
          {ambient.aqi !== null && (
            <div className={`aqi aqi-${aqiBand(ambient.aqi)}`}>
              <LeafIcon />
              <span>Air quality {ambient.aqi}</span>
              <span className="aqi-label">{ambient.aqiLabel}</span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function aqiBand(aqi: number): 'good' | 'fair' | 'poor' {
  return aqi <= 50 ? 'good' : aqi <= 100 ? 'fair' : 'poor';
}

function ConnectionChip({ info }: { info: RelayInfo }) {
  const online = info.status === 'online' && info.code;
  const n = info.controllers.length;
  const text = !online
    ? info.status === 'connecting'
      ? 'Connecting…'
      : 'Offline, retrying'
    : n
      ? `${n} phone${n > 1 ? 's' : ''} connected`
      : 'No phone connected';
  return (
    <div className="chip glass">
      <span className={`dot ${online ? (n ? 'ok' : 'idle') : 'bad'}`} />
      <span>{text}</span>
    </div>
  );
}

function StatusPill({ state }: { state: ScreenState }) {
  let label = 'Mirror';
  if (state.session === 'connecting') label = 'Connecting';
  else if (state.session === 'reconnecting') label = 'Reconnecting';
  else if (state.session !== 'off') label = 'Live';
  else if (state.camera === 'starting') label = 'Starting camera';
  return (
    <div className={`chip glass status s-${state.session}`}>
      <span className="dot" />
      <span>{label}</span>
    </div>
  );
}

function dayLabel(iso: string): string {
  const today = localDate();
  const tomorrow = localDate(new Date(clockNow().getTime() + 86_400_000));
  if (iso === today) return 'Today';
  if (iso === tomorrow) return 'Tomorrow';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString([], { weekday: 'long' });
}

/** Today's plan and look plus the next planned days, from the linked account's calendar. */
function PlannerCard({ data }: { data: ScreenData }) {
  const today = localDate();
  const rows: { key: string; when: string; text: string; color?: string }[] = [];
  if (data.todayOutfit && !data.plans?.some((p) => p.date === today)) {
    rows.push({ key: 'look', when: 'Today', text: data.todayOutfit.headline });
  }
  for (const p of data.plans ?? []) {
    rows.push({ key: p.date, when: dayLabel(p.date), text: p.label, color: p.colors[0] });
  }
  if (!rows.length) return null;
  return (
    <section className="planner glass">
      <div className="planner-head">
        <span className="planner-icon">
          <CalendarIcon />
        </span>
        <span>Your week</span>
      </div>
      <ul>
        {rows.slice(0, 3).map((r) => (
          <li key={r.key}>
            <span className="planner-dot" style={r.color ? { background: r.color } : undefined} />
            <span className="planner-when">{r.when}</span>
            <span className="planner-text">{r.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function greetingFor(name: string | undefined, h = hourAt()): string | null {
  if (!name) return null;
  const part = h < 5 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
  return `Good ${part}, ${name}`;
}

/** Today's saved look, or one the phone just put on show. */
function LookCard({ look }: { look: OutfitView }) {
  return (
    <section className="pane look-card glass">
      <header className="pane-head">
        <span>Today's look</span>
      </header>
      <div className="headline">{look.headline}</div>
      {look.subhead && <div className="subhead">{look.subhead}</div>}
      <div className="items">
        {look.items.slice(0, 4).map((it, i) => {
          const src = photoUrl(it.image, API_BASE);
          return (
            <figure className="item" key={`${it.name}-${i}`}>
              <div className="item-img">
                {src ? <GarmentImage src={src} /> : <div className="ph"><HangerIcon /></div>}
              </div>
              <figcaption>{it.name}</figcaption>
            </figure>
          );
        })}
      </div>
    </section>
  );
}

function PairingPanel({ code, qr }: { code: string; qr: string | null }) {
  return (
    <section className="pane pair-panel glass">
      {qr && <img className="qr" src={qr} alt="Pairing QR code" />}
      <div className="pair-text">
        <div className="pair-title">Connect your phone</div>
        <div className="code">{`${code.slice(0, 3)} ${code.slice(3)}`}</div>
        <p className="pair-hint">Scan the code with your phone's camera, or enter the number in the ZORA app under Screen.</p>
      </div>
    </section>
  );
}

// ── Today: reminders from real data only ────────────────────────────────────

interface Reminder {
  key: string;
  Icon: ComponentType;
  text: string;
  detail?: string;
  tone?: 'alert';
  color?: string;
}

function hourLabel(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: m ? '2-digit' : undefined });
}

function sinceLabel(iso: string): string {
  const mins = Math.max(0, Math.round((clockNow().getTime() - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  return h < 24 ? `${h} h ago` : 'yesterday';
}

function names(list: string[], max = 3): string {
  const shown = list.slice(0, max).join(', ');
  return list.length > max ? `${shown} and ${list.length - max} more` : shown;
}

const VERDICT: Record<'love' | 'maybe' | 'no', string> = {
  love: 'loves your look',
  maybe: 'is unsure about your look',
  no: "isn't keen on your look",
};

/** Exported for tests. Nothing here is made up: no data, no row. */
export function buildReminders(data: ScreenData | null, ambient: Ambient | null): Reminder[] {
  const rows: Reminder[] = [];
  if (ambient?.rain) {
    rows.push({
      key: 'rain',
      Icon: UmbrellaIcon,
      text: `Rain likely from ${hourLabel(ambient.rain.from)}`,
      detail: `${ambient.rain.chance}% chance. Take an umbrella.`,
      tone: 'alert',
    });
  }
  if (!data?.linked) return rows;

  const soon = new Set([localDate(), localDate(new Date(clockNow().getTime() + 86_400_000))]);
  for (const p of (data.plans ?? []).slice(0, 2)) {
    rows.push({
      key: `plan-${p.date}`,
      Icon: CalendarIcon,
      // The pane is already headed Today; only other days say which day.
      text: p.date === localDate() ? p.label : `${dayLabel(p.date)}: ${p.label}`,
      detail: p.hasLook === false && soon.has(p.date) ? 'No outfit picked yet' : undefined,
      color: p.colors[0],
    });
  }
  const laundry = data.unavailable?.laundry ?? [];
  if (laundry.length) {
    rows.push({
      key: 'laundry',
      Icon: WasherIcon,
      text: laundry.length === 1 ? `${laundry[0]} is in the laundry` : `${laundry.length} pieces in the laundry`,
      detail: laundry.length > 1 ? names(laundry) : undefined,
    });
  }
  const away = data.unavailable?.away ?? [];
  if (away.length) {
    rows.push({
      key: 'away',
      Icon: AwayIcon,
      text: away.length === 1 ? `${away[0]} is not at home` : `${away.length} pieces not at home`,
      detail: away.length > 1 ? names(away) : undefined,
    });
  }
  for (const [i, o] of (data.opinions ?? []).slice(0, 2).entries()) {
    rows.push({
      key: `opinion-${i}`,
      Icon: ChatIcon,
      text: `${o.name} ${VERDICT[o.verdict] ?? 'answered'}`,
      detail: `${sinceLabel(o.at)}: ${o.question}`,
    });
  }
  return rows;
}

function TodayPane({ reminders }: { reminders: Reminder[] }) {
  return (
    <section className="pane today glass">
      <header className="pane-head">
        <span>Today</span>
      </header>
      <ul className="reminders">
        {reminders.slice(0, 5).map(({ key, Icon, text, detail, tone, color }) => (
          <li key={key} className={tone ?? ''}>
            <span className="rem-icon" style={color ? { color } : undefined}>
              <Icon />
            </span>
            <span className="rem-body">
              <span className="rem-text">{text}</span>
              {detail && <span className="rem-detail">{detail}</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const NEWS_PAGE = 2;
const NEWS_TURN_MS = 15_000;

/** Headlines, two at a time, turning every 15 seconds: a glance, not a newspaper. */
function NewsPane({ items: all }: { items: Headline[] }) {
  const items = all.slice(0, 8); // the top stories only
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(items.length / NEWS_PAGE));
  useEffect(() => {
    if (pages < 2) return;
    const t = setInterval(() => setPage((p) => (p + 1) % pages), NEWS_TURN_MS);
    return () => clearInterval(t);
  }, [pages]);
  const current = page % pages;
  const shown = items.slice(current * NEWS_PAGE, current * NEWS_PAGE + NEWS_PAGE);
  return (
    <section className="pane news glass">
      <header className="pane-head">
        <span>Headlines</span>
        {pages > 1 && (
          <span className="pager" aria-hidden="true">
            {Array.from({ length: pages }, (_, i) => (
              <span key={i} className={i === current ? 'on' : ''} />
            ))}
          </span>
        )}
      </header>
      <ul className="headlines" key={current}>
        {shown.map((h, i) => (
          <li key={`${current}-${i}`}>
            <span className="hl-title">{h.title}</span>
            {(h.source || h.publishedAt) && (
              <span className="hl-meta">
                {h.source && <span>{h.source}</span>}
                {h.publishedAt && <span>{sinceLabel(h.publishedAt)}</span>}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}


/** Icon for a wardrobe category name, whatever the account calls it. */
function categoryIcon(category: string): ComponentType {
  const c = category.toLowerCase();
  if (/dress|outfit|jumpsuit|saree|gown/.test(c)) return DressIcon;
  if (/bottom|pant|trouser|jean|skirt|short/.test(c)) return BottomIcon;
  if (/jacket|outer|coat|blazer|layer/.test(c)) return JacketIcon;
  if (/shoe|foot|sneaker|boot/.test(c)) return ShoeIcon;
  if (/access|bag|jewel|watch|belt/.test(c)) return BagIcon;
  if (/top|shirt|tee|knit|sweat|hood/.test(c)) return TopIcon;
  return HangerIcon;
}

/** Category of the most recently added wardrobe piece being worn, else the biggest category. */
function activeCategory(data: ScreenData, wearing: Garment[]): string | null {
  const byId = new Map((data.wardrobe ?? []).map((w) => [w.id, w]));
  for (let i = wearing.length - 1; i >= 0; i--) {
    const hit = wearing[i].id ? byId.get(wearing[i].id!) : undefined;
    if (hit) return hit.category;
  }
  const cats = [...(data.categories ?? [])].sort((a, b) => b.count - a.count);
  return cats[0]?.category ?? null;
}

const MAX_RAIL = 5;

/** The account's wardrobe categories, from the database, with what is being worn ticked. */
function CategoryRail({ data, wearing }: { data: ScreenData; wearing: Garment[] }) {
  const active = activeCategory(data, wearing);
  const wornIds = new Set(wearing.map((g) => g.id).filter(Boolean));
  const wornCats = new Set((data.wardrobe ?? []).filter((w) => wornIds.has(w.id)).map((w) => w.category));
  // Photos from the phone are not in the wardrobe: tick the category for the same body area.
  const known = new Set((data.wardrobe ?? []).map((w) => w.id));
  const photoSlots = new Set(wearing.filter((g) => !g.id || !known.has(g.id)).map(slotFor));
  for (const c of data.categories ?? []) {
    if (photoSlots.has(slotFor({ name: c.category, category: c.category }))) wornCats.add(c.category);
  }
  let cats = [...(data.categories ?? [])].sort((a, b) => b.count - a.count);
  if (cats.length > MAX_RAIL) {
    const keep = cats.slice(0, MAX_RAIL);
    if (active && !keep.some((c) => c.category === active)) keep[MAX_RAIL - 1] = cats.find((c) => c.category === active)!;
    cats = keep;
  }
  if (!cats.length) return null;
  return (
    <nav className="rail glass" aria-label="Wardrobe categories">
      {cats.map(({ category, count }) => {
        const Icon = categoryIcon(category);
        return (
          <div key={category} className={`rail-item${category === active ? ' on' : ''}`}>
            <span className="rail-icon">
              <Icon />
            </span>
            <span className="rail-label">{category}</span>
            {wornCats.has(category) ? (
              <span className="rail-tick">
                <CheckIcon />
              </span>
            ) : (
              <span className="rail-count">{count}</span>
            )}
          </div>
        );
      })}
    </nav>
  );
}

/** Before a phone has linked an account: which body areas the current look dresses. */
type SlotKey = 'top' | 'bottom' | 'outfit';
const SLOTS: { key: SlotKey; label: string; Icon: ComponentType }[] = [
  { key: 'top', label: 'Top', Icon: TopIcon },
  { key: 'bottom', label: 'Bottom', Icon: BottomIcon },
  { key: 'outfit', label: 'Full look', Icon: DressIcon },
];
const SLOT_LABEL: Record<SlotKey, string> = { top: 'Top', bottom: 'Bottom', outfit: 'Full look' };

function SlotRail({ wearing }: { wearing: Garment[] }) {
  const filled = new Set(wearing.map(slotFor));
  return (
    <nav className="rail glass" aria-label="Wearing">
      {SLOTS.map(({ key, label, Icon }) => (
        <div key={key} className={`rail-item${filled.has(key) ? ' on' : ''}`}>
          <span className="rail-icon">
            <Icon />
          </span>
          <span className="rail-label">{label}</span>
        </div>
      ))}
    </nav>
  );
}

function TryingOnCard({ wearing, prompt }: { wearing: Garment[]; prompt: string | null }) {
  const name = wearing.length ? wearing.map((g) => g.name).join(' + ') : prompt;
  if (!name) return null;
  return (
    <aside className="trying glass">
      <span className="trying-icon">
        <HangerIcon />
      </span>
      <div className="trying-text">
        <div className="eyebrow">{wearing.length > 1 ? `Trying on ${wearing.length} pieces` : 'Trying on'}</div>
        <div className="trying-name">{name}</div>
      </div>
    </aside>
  );
}

const VISIBLE_TILES = 5;

interface Tile {
  key: string;
  name: string;
  caption: string;
  image?: string;
  swatch?: string;
  worn: boolean;
}

/** The active category's garments from the database; worn pieces ticked and kept in view. */
function WardrobeCarousel({ data, wearing }: { data: ScreenData; wearing: Garment[] }) {
  const active = activeCategory(data, wearing);
  const wardrobe = data.wardrobe ?? [];
  const known = new Set(wardrobe.map((w) => w.id));
  const wornIds = new Set(wearing.map((g) => g.id).filter(Boolean));

  // Photos picked on the phone are not in the wardrobe; show them first so the look is complete.
  const photos: Tile[] = wearing
    .filter((g) => !g.id || !known.has(g.id))
    .map((g, i) => ({ key: `photo-${i}`, name: g.name, caption: 'Your photo', image: g.imageUrl, worn: true }));
  const items: Tile[] = wardrobe
    .filter((w: WardrobeEntry) => w.category === active)
    .map((w) => ({
      key: w.id,
      name: w.name,
      caption: [w.colorName, w.fabric].filter(Boolean).join(' · '),
      image: photoUrl(w.image, API_BASE),
      swatch: w.color,
      worn: wornIds.has(w.id),
    }));
  const tiles = [...photos, ...items];
  if (!tiles.length) return null;

  // Window of five that keeps the first worn piece in view.
  const firstWorn = Math.max(0, tiles.findIndex((t) => t.worn));
  const start = Math.max(0, Math.min(firstWorn - 2, tiles.length - VISIBLE_TILES));
  const shown = tiles.slice(start, start + VISIBLE_TILES);
  const more = { before: start > 0, after: start + VISIBLE_TILES < tiles.length };

  return (
    <div className="carousel glass">
      <span className={`chev${more.before ? '' : ' off'}`} aria-hidden="true">
        <ChevronLeft />
      </span>
      <div className="tiles">
        {shown.map((t) => (
          <figure className={`tile${t.worn ? ' on' : ''}`} key={t.key}>
            <div className="tile-img">
              {t.image ? (
                <GarmentImage src={t.image} />
              ) : (
                <div className="ph" style={t.swatch ? { background: t.swatch } : undefined}>
                  <HangerIcon />
                </div>
              )}
              {t.worn && (
                <span className="tick">
                  <CheckIcon />
                </span>
              )}
            </div>
            <figcaption>
              <span className="tile-name">{t.name}</span>
              {t.caption && <span className="tile-slot">{t.caption}</span>}
            </figcaption>
          </figure>
        ))}
      </div>
      <span className={`chev${more.after ? '' : ' off'}`} aria-hidden="true">
        <ChevronRight />
      </span>
    </div>
  );
}

/** Before an account is linked: just the garments being worn. */
function WearingTray({ wearing }: { wearing: Garment[] }) {
  return (
    <div className="carousel glass">
      <div className="tiles">
        {wearing.map((g, i) => (
          <figure className="tile on" key={g.id ?? `${g.name}-${i}`}>
            <div className="tile-img">
              {g.imageUrl ? (
                <GarmentImage src={g.imageUrl} />
              ) : (
                <div className="ph">
                  <HangerIcon />
                </div>
              )}
              <span className="tick">
                <CheckIcon />
              </span>
            </div>
            <figcaption>
              <span className="tile-name">{g.name}</span>
              <span className="tile-slot">{SLOT_LABEL[slotFor(g)]}</span>
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}

function HintBar({ live, linked }: { live: boolean; linked: boolean }) {
  const text = live
    ? 'Add, swap or remove pieces from the ZORA app'
    : linked
      ? 'Tap a garment in the ZORA app to try it on'
      : 'Pair your phone to see your wardrobe here';
  return (
    <div className="hint-bar glass">
      <span className="hint-icon">
        <PhoneIcon />
      </span>
      <span className="hint-text">{text}</span>
    </div>
  );
}

function Loader({ label }: { label: string }) {
  return (
    <div className="loader glass" role="status">
      <span className="ring" />
      <span>{label}</span>
    </div>
  );
}

/** "Navy oxford shirt" → "navy oxford shirt"; "H&M tee" and "UNIQLO jacket" keep their capitals. */
function inSentence(name: string): string {
  return /^[A-Z][a-z]/.test(name) ? name[0].toLowerCase() + name.slice(1) : name;
}

const KEEP_COMPANY = [
  'Getting the fit just right',
  'Smoothing out the creases',
  'Adjusting it to the way you stand',
  "You're going to look great",
  'Almost there, hold that pose',
];
const LINE_MS = 3200;

/** Exported for tests: what the mirror says, in order, while a look goes on. The last line holds. */
export function dressingLines(wearing: Garment[]): string[] {
  const first =
    wearing.length === 1
      ? `Putting on your ${inSentence(wearing[0].name)}`
      : wearing.length > 1
        ? `Putting your ${wearing.length} pieces together`
        : 'Getting your look ready';
  return [first, ...KEEP_COMPANY];
}

/** Stays with the person while the dressed picture comes up, so a wait never feels like a freeze. */
function DressingLoader({
  wearing,
  queued,
  reconnecting,
}: {
  wearing: Garment[];
  queued: boolean;
  reconnecting: boolean;
}) {
  const lines = dressingLines(wearing);
  const look = lines[0];
  const [i, setI] = useState(0);
  useEffect(() => {
    setI(0);
    const t = setInterval(() => setI((n) => Math.min(n + 1, KEEP_COMPANY.length)), LINE_MS);
    return () => clearInterval(t);
  }, [look]);

  const text = reconnecting
    ? 'Bringing your look back'
    : queued
      ? "Lots of people are dressing up right now. You're next in line soon"
      : lines[Math.min(i, lines.length - 1)];
  return (
    <div className="loader dressing glass" role="status" aria-live="polite">
      <span className="ring" />
      <span className="loader-line" key={text}>
        {text}
      </span>
    </div>
  );
}
