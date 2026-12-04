/**
 * The phone's link to a mirror screen. Works unchanged on Android and web:
 * both have a global WebSocket.
 *
 * Pairing: the user types (or scans) the 6-digit code on the screen; the relay
 * answers with a token, which is stored so the phone reconnects to the same
 * screen on every launch without the code. The token dies if the screen
 * resets its pairing.
 *
 * A mirror shows someone's wardrobe, so connecting needs an account: a QR
 * scanned while signed out is remembered until sign-in is done.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { api } from '@/api/client';
import { API_BASE_URL } from '@/config/api';
import { useAuth } from '@/context/AuthContext';
import { clearPendingMirror, readPendingMirror, savePendingMirror, type PendingMirror } from '@/lib/pendingMirror';
import {
  mirrorSocketUrl,
  type MirrorCommand,
  type ScreenState,
  type ServerToController,
} from '@/mirror/protocol';

const STORAGE_KEY = 'zora.mirror.pairing';
const COMMAND_TIMEOUT_MS = 45_000; // a first try-on includes camera start + Decart dial
const PING_MS = 25_000;

interface Pairing {
  screenId: string;
  token: string;
  screenName: string | null;
}

export type LinkStatus = 'unpaired' | 'connecting' | 'connected' | 'reconnecting';

interface MirrorLink {
  status: LinkStatus;
  /** The screen itself is connected to the relay (we may be, while it is not). */
  screenOnline: boolean;
  screenName: string | null;
  screen: ScreenState | null;
  error: string | null;
  pairing: boolean;
  pair: (code: string) => Promise<void>;
  unpair: () => void;
  send: <T = unknown>(command: MirrorCommand) => Promise<T>;
  /** The signed-in account's wardrobe and face photo have been given to the screen. */
  profileOnScreen: 'waiting' | 'yes' | 'failed';
  /** A connection waiting for sign-in (from the QR, or asked for on the remote). */
  pending: PendingMirror | null;
  /** Remember that they want the mirror, then send them to sign in. */
  connectAfterSignIn: () => Promise<void>;
  /** Signed in and ready: pairs with the remembered code, if there is one. */
  finishPending: () => void;
  cancelPending: () => void;
}

const MirrorContext = createContext<MirrorLink | null>(null);

interface Pending {
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

function deviceName(): string {
  if (Platform.OS === 'android') return 'Android phone';
  if (typeof navigator !== 'undefined' && /iphone|ipad/i.test(navigator.userAgent)) return 'iPhone';
  if (typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent)) return 'Android phone';
  return 'Browser';
}

export function MirrorProvider({ children }: { children: React.ReactNode }) {
  const { session, isLoaded: authLoaded, isSynced } = useAuth();
  const userId = session?.user.id ?? null;
  const [pairingData, setPairingData] = useState<Pairing | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState<LinkStatus>('unpaired');
  const [screenOnline, setScreenOnline] = useState(false);
  const [screen, setScreen] = useState<ScreenState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pairing, setPairing] = useState(false);
  const [queued, setQueued] = useState<PendingMirror | null>(null);
  const [profileOnScreen, setProfileOnScreen] = useState<MirrorLink['profileOnScreen']>('waiting');

  const ws = useRef<WebSocket | null>(null);
  const pending = useRef(new Map<string, Pending>());
  const retry = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pingTimer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  /** Bumped to make stale sockets' handlers no-ops. */
  const generation = useRef(0);
  const pairWaiter = useRef<{ resolve: () => void; reject: (e: Error) => void } | null>(null);
  /** Latest pairing, read by socket handlers so a code-paired socket reconnects by token. */
  const pairingRef = useRef<Pairing | null>(null);

  const failAllPending = useCallback((reason: string) => {
    for (const [, p] of pending.current) {
      clearTimeout(p.timer);
      p.reject(new Error(reason));
    }
    pending.current.clear();
  }, []);

  const closeSocket = useCallback(() => {
    generation.current += 1;
    clearTimeout(retryTimer.current);
    clearInterval(pingTimer.current);
    ws.current?.close();
    ws.current = null;
  }, []);

  const forget = useCallback(
    (message: string | null) => {
      closeSocket();
      failAllPending('Disconnected from the screen.');
      void AsyncStorage.removeItem(STORAGE_KEY);
      pairingRef.current = null;
      setPairingData(null);
      setStatus('unpaired');
      setScreen(null);
      setScreenOnline(false);
      setError(message);
    },
    [closeSocket, failAllPending],
  );

  /**
   * Opens a socket and says hello. Used both for first pairing (with a code)
   * and for every reconnect (with the stored token).
   */
  const connect = useCallback(
    (hello: { code: string } | { screenId: string; token: string }) => {
      closeSocket();
      const gen = generation.current;
      const socket = new WebSocket(mirrorSocketUrl(API_BASE_URL));
      ws.current = socket;
      setStatus((s) => (s === 'connected' || s === 'reconnecting' ? 'reconnecting' : 'connecting'));

      socket.onopen = () => {
        if (gen !== generation.current) return;
        socket.send(JSON.stringify({ type: 'hello', role: 'controller', name: deviceName(), ...hello }));
        pingTimer.current = setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'ping' }));
        }, PING_MS);
      };

      socket.onmessage = (event) => {
        if (gen !== generation.current) return;
        let msg: ServerToController;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }

        switch (msg.type) {
          case 'paired': {
            retry.current = 0;
            const p = { screenId: msg.screenId, token: msg.token, screenName: msg.screenName };
            pairingRef.current = p;
            setPairingData(p);
            void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(p));
            setStatus('connected');
            setScreenOnline(msg.online);
            setError(null);
            pairWaiter.current?.resolve();
            pairWaiter.current = null;
            break;
          }
          case 'screen':
            setScreenOnline(msg.online);
            if (!msg.online) setScreen(null);
            if (msg.name) setPairingData((p) => (p ? { ...p, screenName: msg.name ?? p.screenName } : p));
            break;
          case 'state':
            setScreen(msg.state);
            setScreenOnline(true);
            break;
          case 'reply': {
            const p = pending.current.get(msg.reqId);
            if (!p) break;
            pending.current.delete(msg.reqId);
            clearTimeout(p.timer);
            if (msg.ok) p.resolve(msg.data);
            else p.reject(new Error(msg.error ?? 'The screen could not do that.'));
            break;
          }
          case 'error':
            if (msg.code === 'unknown_code') {
              pairWaiter.current?.reject(new Error(msg.message));
              pairWaiter.current = null;
              closeSocket();
              setStatus('unpaired');
            } else if (msg.code === 'bad_token' || msg.code === 'pairing_revoked') {
              pairWaiter.current?.reject(new Error(msg.message));
              pairWaiter.current = null;
              forget(msg.message);
            } else {
              setError(msg.message);
            }
            break;
        }
      };

      socket.onclose = () => {
        if (gen !== generation.current) return;
        clearInterval(pingTimer.current);
        failAllPending('Lost connection to the screen.');
        ws.current = null;
        if (pairWaiter.current) {
          pairWaiter.current.reject(new Error(`Cannot reach the ZORA server at ${API_BASE_URL}.`));
          pairWaiter.current = null;
          setStatus('unpaired');
          return;
        }
        const saved = pairingRef.current;
        if (!saved) {
          setStatus('unpaired');
          return;
        }
        setStatus('reconnecting');
        setScreenOnline(false);
        const delay = Math.min(15_000, 1000 * 2 ** retry.current++);
        retryTimer.current = setTimeout(
          () => connect({ screenId: saved.screenId, token: saved.token }),
          delay,
        );
      };
    },
    [closeSocket, failAllPending, forget],
  );

  // A QR scanned just now (web: <app>/?pair=123456), or one still waiting.
  useEffect(() => {
    void (async () => {
      // Typed structurally so the native build (no DOM lib) still compiles.
      const w = globalThis as unknown as {
        location?: { href: string };
        history?: { replaceState: (data: null, unused: string, url: string) => void };
      };
      let code: string | null = null;
      if (Platform.OS === 'web' && w.location && w.history) {
        const url = new URL(w.location.href);
        code = url.searchParams.get('pair');
        if (code !== null) {
          url.searchParams.delete('pair');
          w.history.replaceState(null, '', url.toString());
        }
      }
      setQueued(code ? await savePendingMirror(code) : await readPendingMirror());
      setLoaded(true);
    })();
  }, []);

  // Signed in: reconnect to the saved screen. Signed out: take the account off it.
  const lastUser = useRef<string | null>(null);
  useEffect(() => {
    if (!authLoaded || !loaded) return;
    const before = lastUser.current;
    lastUser.current = userId;
    if (!userId) {
      if (!before) return;
      const p = pairingRef.current;
      if (p) {
        api
          .post('/api/mirror/unlink', { screenId: p.screenId, token: p.token })
          .catch((err: unknown) => console.warn('[mirror] unlink failed', err));
      }
      forget(null);
      return;
    }
    void (async () => {
      // A freshly scanned code wins over the screen used last time.
      if ((await readPendingMirror())?.code) return;
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      if (!raw || ws.current) return;
      const p = JSON.parse(raw) as Pairing;
      pairingRef.current = p;
      setPairingData(p);
      connect({ screenId: p.screenId, token: p.token });
    })();
  }, [authLoaded, loaded, userId, connect, forget]);

  useEffect(() => closeSocket, [closeSocket]);

  // Ties the screen to this account so it can show the wardrobe, plan and look,
  // and dress only this person. Needs the profile row, hence isSynced.
  const screenId = pairingData?.screenId;
  const token = pairingData?.token;
  useEffect(() => {
    setProfileOnScreen('waiting');
    if (status !== 'connected' || !userId || !isSynced || !screenId || !token) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const link = (attempt: number) => {
      api
        .post('/api/mirror/link', { screenId, token })
        .then(() => !stopped && setProfileOnScreen('yes'))
        .catch((err: unknown) => {
          console.warn('[mirror] link failed', err);
          if (stopped) return;
          if (attempt < 4) timer = setTimeout(() => link(attempt + 1), 2000 * 2 ** attempt);
          else setProfileOnScreen('failed');
        });
    };
    link(0);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [status, userId, isSynced, screenId, token]);

  const pair = useCallback(
    async (code: string) => {
      if (!userId) throw new Error('Sign in to connect your mirror.');
      const clean = code.replace(/\D/g, '');
      if (clean.length !== 6) throw new Error('The code is 6 digits.');
      setPairing(true);
      setError(null);
      try {
        await new Promise<void>((resolve, reject) => {
          pairWaiter.current = { resolve, reject };
          connect({ code: clean });
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        throw err;
      } finally {
        setPairing(false);
      }
    },
    [connect, userId],
  );

  const cancelPending = useCallback(() => {
    setQueued(null);
    void clearPendingMirror();
  }, []);

  const connectAfterSignIn = useCallback(async () => {
    setQueued(await savePendingMirror(queued?.code ?? null));
  }, [queued]);

  const finishPending = useCallback(() => {
    const code = queued?.code;
    cancelPending();
    // A bad or stale code shows its reason on the remote.
    if (code) pair(code).catch(() => {});
  }, [queued, pair, cancelPending]);

  const send = useCallback(<T,>(command: MirrorCommand): Promise<T> => {
    const socket = ws.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('Not connected to the screen.'));
    }
    const reqId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.current.delete(reqId);
        reject(new Error('The screen did not answer in time.'));
      }, COMMAND_TIMEOUT_MS);
      pending.current.set(reqId, { resolve: resolve as (d: unknown) => void, reject, timer });
      socket.send(JSON.stringify({ type: 'command', reqId, command }));
    });
  }, []);

  const value = useMemo<MirrorLink>(
    () => ({
      status,
      screenOnline,
      screenName: pairingData?.screenName ?? null,
      screen,
      error,
      pairing,
      pair,
      unpair: () => forget(null),
      send,
      profileOnScreen,
      pending: queued,
      connectAfterSignIn,
      finishPending,
      cancelPending,
    }),
    [status, screenOnline, pairingData, screen, error, pairing, pair, forget, send, profileOnScreen, queued, connectAfterSignIn, finishPending, cancelPending],
  );

  return <MirrorContext.Provider value={value}>{children}</MirrorContext.Provider>;
}

export function useMirror(): MirrorLink {
  const ctx = useContext(MirrorContext);
  if (!ctx) throw new Error('useMirror must be used inside <MirrorProvider>');
  return ctx;
}
