/**
 * The assistant's listening manners, independent of which speech engine hears:
 *
 *   wake     hands-free is on, waiting for "Hey ZORA"
 *   command  listening to a request
 *   busy     working or answering; not listening, so ZORA never hears itself
 *
 * Pure logic with the engine and clock passed in, so it can be tested.
 */
import { parseWake } from './wake';

export interface Heard {
  onText: (text: string, final: boolean) => void;
  onEnd: () => void;
  onError: (code: string) => void;
}

export interface Recognizer {
  start(heard: Heard): void;
  stop(): void;
}

export type Phase = 'idle' | 'waiting' | 'listening' | 'thinking';

export interface SessionDeps {
  create: () => Recognizer;
  /**
   * Carries out a request (and speaks). followUp: it expects an answer back.
   * stopped() turns true once the person has stopped it: do and say no more.
   */
  handle: (request: string, stopped: () => boolean) => Promise<{ followUp?: boolean }>;
  /** Cuts ZORA off mid-sentence. */
  interrupt: () => void;
  onPhase: (phase: Phase) => void;
  /** Live caption of what is being said. */
  onHeard: (text: string) => void;
  /** The name was heard: chime, show the panel. */
  onWake: () => void;
  onProblem: (message: string, fatal: boolean) => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
  now?: () => number;
}

const COMMAND_MS = 8_000;
const FOLLOW_UP_MS = 12_000;

type Mode = 'off' | 'wake' | 'command' | 'busy';

export class VoiceSession {
  private mode: Mode = 'off';
  private hands = false;
  private rec: Recognizer | null = null;
  private generation = 0;
  private timer: unknown;
  private restart: unknown;
  private ends: number[] = [];
  private queued: string | null = null;
  private listenAfter = false;
  private woken = false;
  private warned = false;
  /** Moves on whenever a request starts or is stopped. */
  private turn = 0;

  constructor(private d: SessionDeps) {}

  get handsFree(): boolean {
    return this.hands;
  }

  setHandsFree(on: boolean): void {
    this.hands = on;
    if (this.mode === 'busy') return;
    if (on && this.mode === 'off') this.enter('wake');
    if (!on && this.mode === 'wake') this.enter('off');
  }

  /** The mic button: listen for one request. While ZORA is talking it interrupts. */
  listen(): void {
    if (this.mode === 'busy') {
      this.listenAfter = true;
      this.d.interrupt();
      return;
    }
    this.warned = false;
    this.enter('command', COMMAND_MS);
  }

  /**
   * Stops everything at once: speaking, listening, and any request still being
   * worked on. Hands-free goes back to waiting for its name.
   */
  cancel(): void {
    this.turn++;
    this.queued = null;
    this.listenAfter = false;
    this.d.interrupt();
    this.d.onHeard('');
    this.rest();
  }

  /** Page hidden or app closing: let go of the microphone. */
  suspend(): void {
    if (this.mode !== 'busy') this.enter('off');
  }

  resume(): void {
    if (this.mode === 'off' && this.hands) this.enter('wake');
  }

  dispose(): void {
    this.hands = false;
    this.enter('off');
  }

  /** A request from speech, typing or a button. */
  async submit(request: string): Promise<void> {
    if (this.mode === 'busy') {
      this.queued = request;
      this.d.interrupt();
      return;
    }
    this.enter('busy');
    const turn = ++this.turn;
    const stopped = () => turn !== this.turn;
    let followUp = false;
    try {
      followUp = Boolean((await this.d.handle(request, stopped)).followUp);
    } catch (err) {
      if (!stopped()) this.d.onProblem(err instanceof Error ? err.message : 'Something went wrong.', false);
    }
    // Stopped part way: whatever came after has already taken over.
    if (stopped()) return;
    const next = this.queued;
    this.queued = null;
    this.mode = 'off';
    if (next) return this.submit(next);
    if (this.listenAfter || followUp) {
      this.listenAfter = false;
      this.enter('command', FOLLOW_UP_MS);
    } else this.rest();
  }

  private rest(): void {
    this.enter(this.hands ? 'wake' : 'off');
  }

  private enter(mode: Mode, timeout?: number): void {
    const was = this.mode;
    this.mode = mode;
    this.clear();
    this.woken = false;
    if (mode === 'off' || mode === 'busy') this.close();
    // Waking while already listening keeps the same engine running.
    else if (!this.rec || was !== 'wake') {
      this.close();
      this.open();
    }
    if (timeout) this.arm(timeout);
    this.d.onPhase(mode === 'off' ? 'idle' : mode === 'wake' ? 'waiting' : mode === 'command' ? 'listening' : 'thinking');
  }

  private arm(ms: number): void {
    this.clear();
    this.timer = (this.d.setTimer ?? setTimeout)(() => {
      if (this.mode === 'command') {
        this.d.onHeard('');
        this.rest();
      }
    }, ms);
  }

  private clear(): void {
    if (this.timer !== undefined) (this.d.clearTimer ?? clearTimeout)(this.timer as never);
    this.timer = undefined;
  }

  private close(): void {
    this.generation++;
    if (this.restart !== undefined) (this.d.clearTimer ?? clearTimeout)(this.restart as never);
    this.restart = undefined;
    const rec = this.rec;
    this.rec = null;
    rec?.stop();
  }

  private open(): void {
    const generation = ++this.generation;
    const live = () => generation === this.generation;
    try {
      const rec = this.d.create();
      this.rec = rec;
      rec.start({
        onText: (text, final) => live() && this.heard(text, final),
        onEnd: () => live() && this.ended(),
        onError: (code) => live() && this.failed(code),
      });
    } catch {
      this.ended();
    }
  }

  private heard(text: string, final: boolean): void {
    const said = text.trim();
    if (!said) return;
    this.ends = [];
    this.warned = false;
    const { woke, rest } = parseWake(said);
    if (this.mode === 'wake') {
      if (!woke) return;
      if (!this.woken) {
        this.woken = true;
        this.d.onWake();
      }
      this.d.onHeard(rest);
      if (!final) return;
      if (rest) void this.submit(rest);
      else {
        this.mode = 'command';
        this.arm(COMMAND_MS);
        this.d.onPhase('listening');
      }
      return;
    }
    if (this.mode !== 'command') return;
    const request = woke ? rest : said;
    this.arm(COMMAND_MS);
    this.d.onHeard(request);
    if (final && request) {
      this.d.onHeard('');
      void this.submit(request);
    }
  }

  /** Engines stop by themselves after a pause; keep going while we mean to listen. */
  private ended(): void {
    this.rec = null;
    if (this.mode !== 'wake' && this.mode !== 'command') return;
    const now = (this.d.now ?? Date.now)();
    this.ends = [...this.ends.filter((t) => now - t < 10_000), now];
    // Ending over and over means something is wrong: slow down rather than spin.
    const delay = this.ends.length > 5 ? 3000 : 250;
    const generation = this.generation;
    this.restart = (this.d.setTimer ?? setTimeout)(() => {
      this.restart = undefined;
      if (generation === this.generation && (this.mode === 'wake' || this.mode === 'command')) this.open();
    }, delay);
  }

  private failed(code: string): void {
    if (code === 'no-speech' || code === 'aborted') return;
    const fatal: Record<string, string> = {
      'not-allowed': 'Allow the microphone for ZORA in your browser settings.',
      'service-not-allowed': 'This browser has switched speech recognition off.',
      'audio-capture': 'No microphone was found.',
      'language-not-supported': "This browser can't recognise that language.",
    };
    if (fatal[code]) {
      this.hands = false;
      this.enter('off');
      this.d.onProblem(fatal[code], true);
      return;
    }
    if (!this.warned) {
      this.warned = true;
      this.d.onProblem(code === 'network' ? 'Speech recognition needs an internet connection.' : "I couldn't hear that.", false);
    }
  }
}
