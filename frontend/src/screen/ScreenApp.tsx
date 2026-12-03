/**
 * The mirror display. Runs fullscreen on the monitor (Firefox kiosk on the
 * Jetson) and does exactly what the paired phone tells it to.
 *
 * URL options (all optional):
 *   ?api=https://…      backend base URL (default VITE_API_URL)
 *   ?app=https://…      phone app URL encoded in the pairing QR (default this origin)
 *   ?name=Hall%20Mirror shown to phones
 *   ?autostop=3         minutes without a command before a try-on session is closed
 *                       (billing guard; default 1.5 for iKawn, 3 for Decart)
 *   ?sleep=10           minutes without a command before the camera turns off
 *   ?fast=1             Decart fast mode (lower latency, 2× price)
 *   ?provider=decart    force one live try-on provider instead of the server's primary
 *   ?lat=…&lon=…&city=… weather location (default: worked out by the server from the screen's IP)
 *   ?glass=lite         flat panels instead of frosted blur (for a GPU that struggles)
 *
 * Keys, if a keyboard is attached: M mirror · I idle · F fullscreen · R R reset pairing.
 */
import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import QRCode from 'qrcode';

import type { Garment, MirrorCommand, ScreenState, SnapshotReply, TryOnProvider } from '@/mirror/protocol';

import {
  BagIcon,
  BottomIcon,
  CalendarIcon,
  CheckIcon,
  ChevronLeft,
  ChevronRight,
  DressIcon,
  HangerIcon,
  JacketIcon,
  LeafIcon,
  PhoneIcon,
  ShoeIcon,
  SparkIcon,
  TopIcon,
  WeatherIcon,
} from './icons';
import { useCutout } from './cutout';
import { keep, type Kept } from './kept';
import { FocusTracker } from './focus/FocusTracker';
import type { Focus } from './focus/target';
import { localDate, photoUrl, useAmbient, useScreenData, type Ambient, type ScreenData, type WardrobeEntry } from './data';
import { lookLabel, orderOutfit, slotFor, type Look } from './prompts';
import { DecartProvider } from './providers/decart';
import { IkawnProvider } from './providers/ikawn';
import type { LiveProvider, ProviderCallbacks } from './providers/types';
import { ScreenRelay, screenKey, type IncomingCommand, type RelayInfo } from './relay';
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
/** iKawn bills connected time (idle included) from a small test balance, so it stops sooner. */
const autostopMs = (provider: TryOnProvider | null) =>
  Math.max(0.5, Number(AUTOSTOP_PARAM ?? (provider === 'ikawn' ? 1.5 : 3))) * 60_000;
const FORCED_PROVIDER = params.get('provider') as TryOnProvider | null;
const SLEEP_MS = Math.max(1, Number(params.get('sleep') ?? 10)) * 60_000;
const FAST = params.get('fast') === '1';
const LOCATION = { lat: params.get('lat'), lon: params.get('lon'), city: params.get('city') };
const LITE = params.get('glass') === 'lite';

const INITIAL: ScreenState = {
  view: 'idle',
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

async function fetchToken(): Promise<string> {
  const res = await fetch(`${API_BASE}/api/mirror/decart-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ screenKey: screenKey() }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Token request failed (${res.status})`);
  return body.apiKey as string;
}

/** Our backend creates the iKawn session with the account key and returns iKawn's response as is. */
async function createIkawnSession(req: { capability: string; queue?: boolean; idempotencyKey: string }) {
  const res = await fetch(`${API_BASE}/api/mirror/ikawn-session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ screenKey: screenKey(), ...req }),
    cache: 'no-store',
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const hint = res.status === 402 ? ' (out of iKawn seconds)' : '';
    throw new Error(`${body.error ?? `iKawn session failed (${res.status})`}${hint}`);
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

function captureFrame(video: HTMLVideoElement | HTMLCanvasElement, mirrored: boolean): string {
  const vw = (video instanceof HTMLVideoElement ? video.videoWidth : video.width) || 1280;
  const vh = (video instanceof HTMLVideoElement ? video.videoHeight : video.height) || 720;
  const scale = Math.min(1, 1280 / vw);
  const w = Math.round(vw * scale);
  const h = Math.round(vh * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  if (mirrored) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.85);
}

// ── Small hooks ─────────────────────────────────────────────────────────────

function useClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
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
  const ambient = useAmbient(API_BASE, LOCATION);

  /** Face targeting: only the profile owner is dressed. */
  const [focusStatus, setFocusStatus] = useState<Focus['status']>('searching');
  const [focusing, setFocusing] = useState(false);
  const focusRef = useRef<FocusTracker | null>(null);
  focusRef.current ??= new FocusTracker(setFocusStatus);
  const focusHost = useRef<HTMLDivElement>(null);
  /** undefined: not loaded yet, so we don't know whether to target. */
  const faceRef = useRef<{ id: string; url: string } | null | undefined>(null);
  const faceUrl = photoUrl(data?.face?.image, API_BASE);
  faceRef.current = !data ? undefined : data.face && faceUrl ? { id: data.face.id, url: faceUrl } : null;

  const stopFocus = useCallback(() => {
    focusRef.current?.stop();
    setFocusing(false);
  }, []);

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
      next.view = next.session !== 'off' ? 'tryon' : next.camera === 'on' || next.camera === 'starting' ? 'mirror' : 'idle';
      return next;
    });
  }, []);

  const notify = useCallback(
    (kind: 'error' | 'info', text: string) => patch({ message: { kind, text } }),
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

  // Engine is created once the server says which providers exist.
  useEffect(() => {
    if (!config) return;
    const cb: ProviderCallbacks = {
      onState: (s) =>
        patch({
          session: s === 'disconnected' ? 'off' : s,
          ...(s === 'disconnected' ? { autoStopAt: null } : {}),
        }),
      onOutput: setOutput,
      onTick: (seconds) => patch({ sessionSeconds: seconds }),
      onNotice: notify,
    };
    const make = (name: TryOnProvider): LiveProvider =>
      name === 'ikawn'
        ? new IkawnProvider(createIkawnSession, cb)
        : new DecartProvider(fetchToken, cb, { model: config.model, fast: FAST });
    const available = [config.primary, config.fallback].filter((p): p is TryOnProvider => Boolean(p));
    const order = FORCED_PROVIDER && available.includes(FORCED_PROVIDER) ? [FORCED_PROVIDER] : available;

    const engine = new TryOnEngine(order.map(make), {
      inputFor: async (camera) => {
        const face = faceRef.current;
        const focus = focusRef.current!;
        if (face === undefined) throw new Error('Still loading your profile. Try again in a moment.');
        if (!face) {
          stopFocus();
          return camera;
        }
        // Any failure here stops the try-on: with a face photo set, never dress just anyone.
        await focus.setProfile(face.id, face.url);
        const fresh = !focus.running;
        const input = await focus.start(camera);
        setFocusing(true);
        if (fresh && !(await focus.waitForOwner(20_000))) {
          stopFocus();
          throw new Error("I couldn't pick you out. Face the mirror, with no one in front of you, and try again.");
        }
        return input;
      },
      onState: cb.onState,
      onProvider: (provider) => patch({ provider }),
      onNotice: notify,
    });
    engine.prepare();
    engineRef.current = engine;
    return () => {
      engine.shutdown();
      stopFocus();
    };
  }, [config, patch, notify, stopFocus]);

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

  const goIdle = useCallback(() => {
    engineRef.current?.shutdown();
    stopFocus();
    setCamera(null);
    setWearing([]);
    setKept([]);
    setComparing(false);
    patch({ camera: 'off', session: 'off', garment: null, prompt: null, autoStopAt: null, provider: null });
  }, [patch, stopFocus]);

  const tryOn = useCallback(
    async (look: Look) => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Still connecting to the server…');
      if (!engine.hasProvider) {
        throw new Error('Live try-on is not configured on the server (IKAWN_API_KEY or DECART_API_KEY).');
      }
      setComparing(false);
      await ensureCamera();
      const warnings = (look.outfit ?? (look.garment ? [look.garment] : [])).map((g) => g.warning).filter(Boolean);
      setWearing(look.outfit ? orderOutfit(look.outfit) : look.garment ? [look.garment] : []);
      patch({
        garment: look.garment,
        // The chip shows a garment's photo; for an outfit or free text, its label.
        prompt: look.garment ? null : lookLabel(look),
        message: warnings.length ? { kind: 'info', text: warnings.join(' · ') } : null,
        autoStopAt: Date.now() + autostopMs(stateRef.current.provider ?? config?.primary ?? null),
      });
      try {
        await engine.apply(look);
      } catch (err) {
        setWearing([]);
        stopFocus();
        patch({ session: 'off', autoStopAt: null });
        throw err;
      }
    },
    [config, ensureCamera, patch, stopFocus],
  );

  /** The current frame as it appears on the mirror. */
  const grab = useCallback((): string => {
    if (focusRef.current?.running) return captureFrame(focusRef.current.view, true);
    const useOut = Boolean(output && outRef.current?.videoWidth);
    const video = useOut ? outRef.current : camRef.current;
    if (!video?.videoWidth) throw new Error('Nothing on screen to capture — start the mirror first.');
    // Mirrored on screen with CSS (camera, iKawn) must be flipped in the capture too;
    // Decart's output arrives already mirrored.
    const flip = useOut ? stateRef.current.provider !== 'decart' : true;
    return captureFrame(video, flip);
  }, [output]);

  const handleCommand = useCallback(
    async (cmd: MirrorCommand): Promise<unknown> => {
      lastCommandAt.current = Date.now();
      if (stateRef.current.session !== 'off') {
        patch({ autoStopAt: Date.now() + autostopMs(stateRef.current.provider) });
      }

      switch (cmd.action) {
        case 'session.start':
        case 'view':
          if (cmd.action === 'view' && cmd.view === 'idle') return goIdle();
          engineRef.current?.close();
          stopFocus();
          setWearing([]);
          patch({ garment: null, prompt: null });
          await ensureCamera();
          return;
        case 'session.stop':
          return goIdle();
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
          stopFocus();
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
    [ensureCamera, goIdle, grab, patch, stopFocus, tryOn],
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
          const error = err instanceof Error ? err.message : String(err);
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

  // Billing guard + sleep timer.
  useEffect(() => {
    const t = setInterval(() => {
      const s = stateRef.current;
      if (s.autoStopAt && Date.now() > s.autoStopAt && engineRef.current?.sessionOpen) {
        engineRef.current.close();
        stopFocus();
        setWearing([]);
        patch({ garment: null, prompt: null, autoStopAt: null });
        notify('info', 'Try-on paused to save credits. Pick a garment to continue.');
      }
      if (engineRef.current?.sessionOpen && (focusRef.current?.lostFor ?? 0) > 30_000) {
        engineRef.current.close();
        stopFocus();
        setWearing([]);
        patch({ garment: null, prompt: null, autoStopAt: null });
        notify('info', "Try-on stopped: I haven't seen you for a while.");
      }
      if (s.camera === 'on' && s.session === 'off' && Date.now() - lastCommandAt.current > SLEEP_MS) {
        goIdle();
      }
    }, 2000);
    return () => clearInterval(t);
  }, [goIdle, notify, patch, stopFocus]);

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

  // A face photo added, replaced or removed mid-session: end it, the next pick uses the new one.
  const faceId = data?.face?.id;
  // Load the models and learn the face ahead of time, so the first try-on isn't kept waiting.
  useEffect(() => {
    const face = faceRef.current;
    if (face) focusRef.current!.setProfile(face.id, face.url).catch((err: Error) => notify('error', err.message));
  }, [faceId, notify]);
  useEffect(() => {
    if (!engineRef.current?.sessionOpen) return;
    engineRef.current.close();
    stopFocus();
    setWearing([]);
    patch({ garment: null, prompt: null, autoStopAt: null });
    notify('info', 'Face photo changed. Pick a garment to continue.');
  }, [faceId, notify, patch, stopFocus]);

  // The targeted view is a canvas the tracker owns; feed it the dressed video.
  useEffect(() => {
    const view = focusRef.current!.view;
    view.className = 'feed cam on';
    if (focusing) focusHost.current?.appendChild(view);
    return () => view.remove();
  }, [focusing]);
  useEffect(() => {
    const ready = focusing && output && state.session !== 'reconnecting';
    focusRef.current!.setOutput(ready ? outRef.current : null, state.provider === 'decart');
  }, [focusing, output, state.session, state.provider]);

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

  const showVideo = state.view !== 'idle';
  const live = state.session !== 'off';
  // While a dropped session reconnects its old output is frozen or black: show the plain mirror.
  const showingOutput = Boolean(output) && live && state.session !== 'reconnecting';

  const linked = Boolean(data?.linked);
  const firstName = data?.user?.name?.split(/\s+/)[0];
  // A look pushed from the phone wins; otherwise today's saved look from the database.
  const todayLook: OutfitView | null = state.outfit
    ? { headline: state.outfit.headline, subhead: state.outfit.subhead ?? null, items: state.outfit.items.map((it) => ({ name: it.name, image: it.imageUrl ?? null })) }
    : data?.todayOutfit
      ? { headline: data.todayOutfit.headline, subhead: data.todayOutfit.subhead, items: data.todayOutfit.items }
      : null;

  return (
    <div className={`screen view-${state.view}${LITE ? ' lite' : ''}`}>
      <video ref={camRef} className={`feed cam ${showVideo && !showingOutput && !focusing ? 'on' : ''}`} autoPlay playsInline muted />
      <video
        ref={outRef}
        className={`feed out ${showVideo && showingOutput && !focusing ? 'on' : ''} ${state.provider === 'decart' ? '' : 'flip'}`}
        autoPlay
        playsInline
        muted
      />
      <div ref={focusHost} />
      {state.view === 'idle' && <Backdrop />}
      {showVideo && <div className="scrim" />}

      <div className="stage">
        <div className="col-left">
          <ClockCard compact={showVideo} ambient={ambient} />
          {showVideo && linked && data && (
            <CategoryRail data={data} wearing={wearing} />
          )}
          {showVideo && !linked && live && <SlotRail wearing={wearing} />}
        </div>

        <div className="col-right">
          <ConnectionChip info={relayInfo} />
          {showVideo && <StatusPill state={state} />}
          {live && focusing && (
            <div className="chip glass" role="status">
              <span className={`dot ${focusStatus === 'locked' ? 'ok' : 'idle'}`} />
              <span>{focusStatus === 'locked' ? 'Dressing only you' : focusStatus === 'blocked' ? "Someone's in front of you" : 'Looking for you…'}</span>
            </div>
          )}
          {linked && data && <PlannerCard data={data} />}
          {live && <TryingOnCard wearing={wearing} prompt={state.prompt} />}
        </div>

        {state.view === 'idle' && <IdleCenter name={firstName} look={todayLook} />}
        {state.view === 'idle' && <PairingPanel info={relayInfo} qr={qr} />}

        {showVideo && (
          <>
            {live && !showingOutput && <Loader label={state.session === 'reconnecting' ? 'Reconnecting…' : 'Dressing you…'} />}
            {!live && state.camera === 'starting' && <Loader label="Starting camera…" />}
            <footer className="bottom">
              {linked && data?.wardrobe?.length ? (
                <WardrobeCarousel data={data} wearing={wearing} />
              ) : (
                live && wearing.length > 0 && <WearingTray wearing={wearing} />
              )}
              <HintBar live={live} linked={linked} seconds={state.sessionSeconds} />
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

/** Soft moving light behind the idle screen, so the frosted panels have something to frost. */
function Backdrop() {
  return (
    <div className="ambient" aria-hidden="true">
      <span className="orb a" />
      <span className="orb b" />
      <span className="orb c" />
    </div>
  );
}

function ClockCard({ compact, ambient }: { compact: boolean; ambient: Ambient | null }) {
  const now = useClock();
  // System clock and locale: 12/24-hour as the device is set, "am/pm" small so it never wraps.
  const parts = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit' }).formatToParts(now);
  const time = parts
    .filter((p) => p.type === 'hour' || p.type === 'minute' || (p.type === 'literal' && p.value.trim() === ':'))
    .map((p) => p.value)
    .join('');
  const period = parts.find((p) => p.type === 'dayPeriod')?.value;
  const date = now.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <section className={`clock-card glass${compact ? ' compact' : ''}`}>
      <div className="time">
        {time}
        {period && <span className="period">{period}</span>}
      </div>
      <div className="date">{date}</div>
      {ambient && (
        <>
          <div className="rule" />
          <div className="weather">
            <WeatherIcon code={ambient.code} />
            <span className="temp">{ambient.temperature}°</span>
            <span className="hilo">
              H {ambient.high}° · L {ambient.low}°
            </span>
          </div>
          <div className="weather-label">
            {ambient.label}
            {ambient.city ? ` · ${ambient.city}` : ''}
          </div>
          {ambient.aqi !== null && (
            <div className={`aqi aqi-${aqiBand(ambient.aqi)}`}>
              <LeafIcon />
              AQI {ambient.aqi} · {ambient.aqiLabel}
            </div>
          )}
        </>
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
      : 'Offline · retrying'
    : n
      ? `${n} phone${n > 1 ? 's' : ''} connected`
      : 'No phone connected';
  return (
    <div className="chip glass">
      <span className={`dot ${online ? (n ? 'ok' : 'idle') : 'bad'}`} />
      <span>{text}</span>
      {online && n > 0 && info.code && <span className="chip-code">{`${info.code.slice(0, 3)} ${info.code.slice(3)}`}</span>}
    </div>
  );
}

function StatusPill({ state }: { state: ScreenState }) {
  let label = 'Mirror';
  if (state.session === 'connecting') label = 'Connecting';
  else if (state.session === 'reconnecting') label = 'Reconnecting';
  else if (state.session !== 'off') label = state.provider === 'decart' ? 'Live · Decart' : state.provider === 'ikawn' ? 'Live · iKawn' : 'Live';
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
  const tomorrow = localDate(new Date(Date.now() + 86_400_000));
  if (iso === today) return 'Today';
  if (iso === tomorrow) return 'Tomorrow';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString([], { weekday: 'short', day: 'numeric' });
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

function greeting(h: number): string {
  if (h < 5) return 'Good night';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

function IdleCenter({ name, look }: { name?: string; look: OutfitView | null }) {
  const now = useClock();
  return (
    <section className={`idle-center${look ? ' has-look' : ''}`}>
      <div className="wordmark">ZORA</div>
      <h1 className="greeting">
        {greeting(now.getHours())}
        {name ? `, ${name}` : ''}
      </h1>
      <p className="sub">Your mirror is ready when you are.</p>

      {look && (
        <div className="look-card glass">
          <div className="eyebrow">
            <SparkIcon /> Today's look
          </div>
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
        </div>
      )}
    </section>
  );
}

function PairingPanel({ info, qr }: { info: RelayInfo; qr: string | null }) {
  if (info.status !== 'online' || !info.code) return null;
  if (info.controllers.length) {
    return (
      <section className="pair-panel glass ready">
        <span className="pair-icon">
          <PhoneIcon />
        </span>
        <div>
          <div className="pair-title">Phone connected</div>
          <div className="pair-hint">Open Lens → Real-time try-on in the ZORA app to wake the mirror.</div>
        </div>
      </section>
    );
  }
  return (
    <section className="pair-panel glass">
      {qr && <img className="qr" src={qr} alt="Pairing QR code" />}
      <div className="pair-text">
        <div className="eyebrow">Connect your phone</div>
        <div className="code">{`${info.code.slice(0, 3)} ${info.code.slice(3)}`}</div>
        <ol className="steps">
          <li>Scan the code with your phone camera</li>
          <li>Or open ZORA → Screen and type the number</li>
        </ol>
      </div>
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
        <div className="eyebrow">{wearing.length > 1 ? `Trying on · ${wearing.length} pieces` : 'Trying on'}</div>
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

function formatSeconds(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

function HintBar({ live, linked, seconds }: { live: boolean; linked: boolean; seconds: number }) {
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
      {live && seconds > 0 && <span className="hint-meta">{formatSeconds(seconds)} live</span>}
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
