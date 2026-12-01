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
 *   ?lat=…&lon=…&city=… weather location
 *   ?glass=lite         flat panels instead of frosted blur (for a GPU that struggles)
 *
 * Keys, if a keyboard is attached: M mirror · I idle · F fullscreen · R R reset pairing.
 */
import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import QRCode from 'qrcode';

import type { Garment, MirrorCommand, ScreenState, SnapshotReply, TryOnProvider } from '@/mirror/protocol';

import {
  BottomIcon,
  CheckIcon,
  DressIcon,
  HangerIcon,
  PhoneIcon,
  SparkIcon,
  TopIcon,
  WeatherIcon,
} from './icons';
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
const LAT = Number(params.get('lat') ?? 30.3398);
const LON = Number(params.get('lon') ?? 76.3869);
const CITY = params.get('city') ?? 'Patiala';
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

function captureFrame(video: HTMLVideoElement, mirrored: boolean): string {
  const scale = Math.min(1, 1280 / (video.videoWidth || 1280));
  const w = Math.round((video.videoWidth || 1280) * scale);
  const h = Math.round((video.videoHeight || 720) * scale);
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

function useWeather(): { temp: number; code: number } | null {
  const [w, setW] = useState<{ temp: number; code: number } | null>(null);
  useEffect(() => {
    const load = async () => {
      try {
        const r = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}&current_weather=true`,
        );
        const j = await r.json();
        if (j?.current_weather) {
          setW({ temp: Math.round(j.current_weather.temperature), code: j.current_weather.weathercode });
        }
      } catch {
        /* offline: the idle screen just omits weather */
      }
    };
    void load();
    const t = setInterval(load, 15 * 60_000);
    return () => clearInterval(t);
  }, []);
  return w;
}

function weatherLabel(code: number): string {
  if (code === 0) return 'Clear';
  if (code <= 3) return 'Partly cloudy';
  if (code <= 48) return 'Foggy';
  if (code <= 67) return 'Rain';
  if (code <= 77) return 'Snow';
  if (code <= 82) return 'Showers';
  return 'Storms';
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
      onState: cb.onState,
      onProvider: (provider) => patch({ provider }),
      onNotice: notify,
    });
    engine.prepare();
    engineRef.current = engine;
    return () => engine.shutdown();
  }, [config, patch, notify]);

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
    setCamera(null);
    setWearing([]);
    patch({ camera: 'off', session: 'off', garment: null, prompt: null, autoStopAt: null, provider: null });
  }, [patch]);

  const tryOn = useCallback(
    async (look: Look) => {
      const engine = engineRef.current;
      if (!engine) throw new Error('Still connecting to the server…');
      if (!engine.hasProvider) {
        throw new Error('Live try-on is not configured on the server (IKAWN_API_KEY or DECART_API_KEY).');
      }
      await ensureCamera();
      setWearing(look.outfit ? orderOutfit(look.outfit) : look.garment ? [look.garment] : []);
      patch({
        garment: look.garment,
        // The chip shows a garment's photo; for an outfit or free text, its label.
        prompt: look.garment ? null : lookLabel(look),
        message: null,
        autoStopAt: Date.now() + autostopMs(stateRef.current.provider ?? config?.primary ?? null),
      });
      try {
        await engine.apply(look);
      } catch (err) {
        setWearing([]);
        patch({ session: 'off', autoStopAt: null });
        throw err;
      }
    },
    [config, ensureCamera, patch],
  );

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
          setWearing([]);
          patch({ garment: null, prompt: null, autoStopAt: null });
          return;
        case 'outfit.show':
          patch({ outfit: { ...cmd.outfit, items: cmd.outfit.items.map(withResolvedImage) } });
          return;
        case 'outfit.hide':
          patch({ outfit: null });
          return;
        case 'snapshot': {
          const useOut = Boolean(output && outRef.current?.videoWidth);
          const video = useOut ? outRef.current : camRef.current;
          if (!video?.videoWidth) throw new Error('Nothing on screen to capture — start the mirror first.');
          // Mirrored on screen with CSS (camera, iKawn) must be flipped in the capture too;
          // Decart's output arrives already mirrored.
          const flip = useOut ? stateRef.current.provider !== 'decart' : true;
          return { image: captureFrame(video, flip) } satisfies SnapshotReply;
        }
        case 'pairing.reset':
          setTimeout(() => relayRef.current?.resetPairing(), 300);
          return;
      }
    },
    [ensureCamera, goIdle, output, patch, tryOn],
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
    );
    relayRef.current = relay;
    relay.start();
    return () => relay.stop();
  }, [notify]);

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
        setWearing([]);
        patch({ garment: null, prompt: null, autoStopAt: null });
        notify('info', 'Try-on paused to save credits. Pick a garment to continue.');
      }
      if (s.camera === 'on' && s.session === 'off' && Date.now() - lastCommandAt.current > SLEEP_MS) {
        goIdle();
      }
    }, 2000);
    return () => clearInterval(t);
  }, [goIdle, notify, patch]);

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

  const showVideo = state.view !== 'idle';
  const live = state.session !== 'off';
  // While a dropped session reconnects its old output is frozen or black: show the plain mirror.
  const showingOutput = Boolean(output) && live && state.session !== 'reconnecting';

  return (
    <div className={`screen view-${state.view}${LITE ? ' lite' : ''}`}>
      <video ref={camRef} className={`feed cam ${showVideo && !showingOutput ? 'on' : ''}`} autoPlay playsInline muted />
      <video
        ref={outRef}
        className={`feed out ${showVideo && showingOutput ? 'on' : ''} ${state.provider === 'decart' ? '' : 'flip'}`}
        autoPlay
        playsInline
        muted
      />
      {state.view === 'idle' && <Ambient />}
      {/* Darkens the top and bottom of the camera picture so the panels stay readable. */}
      {showVideo && <div className="scrim" />}

      <div className="stage">
        <header className="top">
          <ClockCard compact={showVideo} />
          <div className="top-right">
            <ConnectionChip info={relayInfo} />
            {showVideo && <StatusPill state={state} />}
          </div>
        </header>

        {state.view === 'idle' && <IdleCenter outfit={state.outfit} />}
        {state.view === 'idle' && <PairingPanel info={relayInfo} qr={qr} />}

        {showVideo && (
          <>
            {live && <SlotRail wearing={wearing} />}
            {live && <TryingOnCard wearing={wearing} prompt={state.prompt} />}
            {live && !showingOutput && <Loader label={state.session === 'reconnecting' ? 'Reconnecting…' : 'Dressing you…'} />}
            {!live && state.camera === 'starting' && <Loader label="Starting camera…" />}
            <footer className="bottom">
              {live && wearing.length > 0 && <WearingTray wearing={wearing} />}
              <HintBar live={live} seconds={state.sessionSeconds} />
            </footer>
          </>
        )}

        {state.message && (
          <div className={`toast glass ${state.message.kind}`} role="status">
            {state.message.text}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Pieces ──────────────────────────────────────────────────────────────────

/** Soft moving light behind the idle screen, so the frosted panels have something to frost. */
function Ambient() {
  return (
    <div className="ambient" aria-hidden="true">
      <span className="orb a" />
      <span className="orb b" />
      <span className="orb c" />
    </div>
  );
}

function ClockCard({ compact }: { compact: boolean }) {
  const now = useClock();
  const weather = useWeather();
  // Follow the system's 12/24-hour preference, with "am/pm" set small so the time never wraps.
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
      {weather && (
        <>
          <div className="rule" />
          <div className="weather">
            <WeatherIcon code={weather.code} />
            <span className="temp">{weather.temp}°C</span>
          </div>
          <div className="weather-label">
            {weatherLabel(weather.code)} · {CITY}
          </div>
        </>
      )}
    </section>
  );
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

function greeting(h: number): string {
  if (h < 5) return 'Good night';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

function IdleCenter({ outfit }: { outfit: ScreenState['outfit'] }) {
  const now = useClock();
  return (
    <section className={`idle-center${outfit ? ' has-look' : ''}`}>
      <div className="wordmark">ZORA</div>
      <h1 className="greeting">{greeting(now.getHours())}</h1>
      <p className="sub">Your mirror is ready when you are.</p>

      {outfit && (
        <div className="look-card glass">
          <div className="eyebrow">
            <SparkIcon /> Today's look
          </div>
          <div className="headline">{outfit.headline}</div>
          {outfit.subhead && <div className="subhead">{outfit.subhead}</div>}
          <div className="items">
            {outfit.items.slice(0, 4).map((it, i) => (
              <figure className="item" key={it.id ?? i}>
                {it.imageUrl ? <img src={it.imageUrl} alt="" /> : <div className="ph" />}
                <figcaption>{it.name}</figcaption>
              </figure>
            ))}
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

type SlotKey = 'top' | 'bottom' | 'outfit';
const SLOTS: { key: SlotKey; label: string; Icon: ComponentType }[] = [
  { key: 'top', label: 'Top', Icon: TopIcon },
  { key: 'bottom', label: 'Bottom', Icon: BottomIcon },
  { key: 'outfit', label: 'Full look', Icon: DressIcon },
];

/** Which parts of the body the current look dresses. */
function SlotRail({ wearing }: { wearing: Garment[] }) {
  const filled = new Set(wearing.map(slotFor));
  return (
    <nav className="rail glass" aria-label="Wearing">
      {SLOTS.map(({ key, label, Icon }) => (
        <div key={key} className={`rail-item${filled.has(key) ? ' on' : ''}`}>
          <span className="rail-icon">
            <Icon />
          </span>
          <span>{label}</span>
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

const SLOT_LABEL: Record<SlotKey, string> = { top: 'Top', bottom: 'Bottom', outfit: 'Full look' };

function WearingTray({ wearing }: { wearing: Garment[] }) {
  return (
    <div className="tray glass">
      {wearing.map((g, i) => (
        <figure className="tile on" key={g.id ?? `${g.name}-${i}`}>
          <div className="tile-img">
            {g.imageUrl ? (
              <img src={g.imageUrl} alt="" />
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
            <span className="tile-slot">{SLOT_LABEL[slotFor(g)]}</span>
            <span className="tile-name">{g.name}</span>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

function formatSeconds(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

function HintBar({ live, seconds }: { live: boolean; seconds: number }) {
  return (
    <div className="hint-bar glass">
      <span className="hint-icon">
        <PhoneIcon />
      </span>
      <span className="hint-text">
        {live ? 'Add, swap or remove pieces from the ZORA app' : 'Pick a garment in the ZORA app to try it on'}
      </span>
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
