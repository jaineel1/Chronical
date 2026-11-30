/**
 * The browser's own speech recognition (`SpeechRecognition` / `webkitSpeechRecognition`) behind the same
 * `DictationHub` the host's dictation gives, for views where the host offers none (the Claude iPhone app,
 * iPhone Safari). Hands-free conversation, "Hey Claude" and the echo handling in `useVoice` run on it
 * unchanged. It is only ever used when host dictation is absent (`getDictationHub` in `voice.ts`), so the
 * two never run together.
 *
 * What it reports, in the host's words: `starting` at once when `start()` did not throw (a permission
 * prompt may take a while; the watchdog below covers a start that never comes), `listening` when the
 * browser says it hears, `paused` while the device's voice speaks, and `idle` with a reason when the
 * session ends: `stopped` (asked), `not_granted` (refused), `upstream_error` (gave up after 3 failed starts
 * in a row, or nothing in `START_GRACE_MS`).
 *
 * Browser quirks handled here:
 * - Recognition ends by itself after a pause or about a minute (iOS): while the session is meant to be
 *   open it is started again on `end`, after a short backoff, never in a tight loop.
 * - `start()` must run inside the tap the first time: `start()` here calls it synchronously.
 * - `not-allowed`, `service-not-allowed` and `audio-capture` mean refused: the page gives the browser path
 *   up (`killBrowserMic`) and the microphone with it (`killMic`), so the next tap is keyboard talk.
 *   `no-speech` and `aborted` are ignored.
 * - A guess that never became final when recognition ends (iOS often leaves it so) is sent as final.
 * - Recognition and `speechSynthesis` fight on iOS: while the device's voice speaks, recognition is
 *   stopped (`paused`) and started again once it ends. What is heard just after is still echo to `useVoice`.
 */
import { killBrowserMic, killMic } from './failover';
import type { DictationEvents, DictationHub } from './voice';

/** The parts of a recognition object used here. */
export interface RecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives?: number;
  onstart: ((e: unknown) => void) | null;
  onaudiostart?: ((e: unknown) => void) | null;
  onresult: ((e: RecognitionResultEvent) => void) | null;
  onerror: ((e: { error?: string; message?: string }) => void) | null;
  onend: ((e: unknown) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export interface RecognitionResultEvent {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; length: number; [i: number]: { transcript: string } | undefined }>;
}

export type RecognitionCtor = new () => RecognitionLike;

/** Something that speaks, so recognition can pause while it does (the device's voice). */
export interface SpeakingSource {
  speaking(): boolean;
  subscribe(fn: () => void): () => void;
}

/** Error codes that mean this view will not give the browser's recognition a microphone. */
export const REFUSED_CODES = new Set(['not-allowed', 'service-not-allowed', 'audio-capture']);
/** Error codes that mean nothing (a quiet moment, our own abort). */
export const IGNORED_CODES = new Set(['no-speech', 'aborted']);
/** Starts in a row that end without hearing before the session gives up. */
export const MAX_FAILED_STARTS = 3;
/** Wait before starting again after recognition ended by itself, and per failed start after a failure. */
export const RESTART_MS = 250;
export const BACKOFF_MS = 600;
/** Wait after the device's voice stops before listening again. */
export const RESUME_MS = 200;
/** A start that shows no sign of listening in this long (a permission prompt answered included) failed. */
export const START_GRACE_MS = 10_000;
/** Longest wait for recognition to end after `stop()`. */
export const STOP_MS = 1500;

/** The recognition class of this browser, or null. */
export function recognitionCtor(w: unknown = typeof window === 'undefined' ? undefined : window): RecognitionCtor | null {
  const g = w as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor } | undefined;
  const C = g?.SpeechRecognition ?? g?.webkitSpeechRecognition;
  return typeof C === 'function' ? C : null;
}

/** English with no region or with India's is heard as Indian English (names come out right); else the browser's. */
export function speechLang(lang: string | undefined): string {
  const l = (lang ?? '').trim();
  if (!l) return 'en-IN';
  const [base, region] = l.split(/[-_]/);
  if (base?.toLowerCase() === 'en' && (!region || region.toUpperCase() === 'IN')) return 'en-IN';
  return l;
}

export interface BrowserDictationDeps {
  Ctor: RecognitionCtor;
  lang: string;
  /** Pause while this speaks. */
  hold?: SpeakingSource | null;
  /** Called once with the error code when the browser refuses; defaults to the page's flags. */
  onRefused?(code: string): void;
}

export interface BrowserDictation extends DictationHub {
  /** True while a session is meant to be open. */
  isOpen(): boolean;
}

function refusedDefault(code: string): void {
  killBrowserMic(code);
  killMic('not_granted');
}

function errorOf(e: unknown): Error & { code: string } {
  const message = e instanceof Error && e.message ? e.message : 'Speech recognition did not start.';
  return Object.assign(new Error(message), { code: (e as { name?: string } | null)?.name ?? 'start_failed' });
}

export function createBrowserDictation(deps: BrowserDictationDeps): BrowserDictation {
  const subs = new Set<DictationEvents>();
  const onRefused = deps.onRefused ?? refusedDefault;
  let rec: RecognitionLike | null = null;
  /** A session is meant to be open. */
  let want = false;
  let paused = false;
  let refused = false;
  /** Failed starts in a row. */
  let failures = 0;
  /** The current instance said it hears. */
  let heard = false;
  /** Results of the current instance already sent as final, by index. */
  let finalUpTo = 0;
  let partial = '';
  let restartTimer: ReturnType<typeof setTimeout> | undefined;
  let graceTimer: ReturnType<typeof setTimeout> | undefined;
  let state = 'idle';
  const stopWaiters: (() => void)[] = [];

  const emit = (next: string, reason?: string) => {
    if (next === state && next !== 'idle') return;
    if (next === 'idle' && state === 'idle') return;
    state = next;
    subs.forEach((s) => s.onState?.(next, reason));
  };
  const partialOut = (text: string) => subs.forEach((s) => s.onPartial?.(text));
  const finalOut = (text: string) => subs.forEach((s) => s.onFinal?.(text));

  const flushWaiters = () => stopWaiters.splice(0).forEach((fn) => fn());

  /** Drop the current instance without hearing from it again. */
  const detach = (how: 'stop' | 'abort' | 'none') => {
    const r = rec;
    rec = null;
    if (!r) return;
    r.onstart = r.onresult = r.onerror = r.onend = null;
    if (r.onaudiostart !== undefined) r.onaudiostart = null;
    try {
      if (how === 'abort') r.abort();
      else if (how === 'stop') r.stop();
    } catch {
      /* already ended */
    }
  };

  const flushPartial = () => {
    const p = partial.trim();
    partial = '';
    if (p) finalOut(p);
  };

  /** The session is over: tell the listeners once. */
  const close = (reason: string) => {
    want = false;
    paused = false;
    clearTimeout(restartTimer);
    clearTimeout(graceTimer);
    detach('abort');
    emit('idle', reason);
    flushWaiters();
  };

  const refuse = (code: string) => {
    refused = true;
    partial = '';
    onRefused(code);
    close('not_granted');
  };

  const schedule = (ms: number) => {
    clearTimeout(restartTimer);
    restartTimer = setTimeout(() => {
      if (want && !paused && !rec) void launch(false);
    }, ms);
  };

  /** A start ended without hearing: try again later, or give up. */
  const failed = () => {
    failures += 1;
    if (failures >= MAX_FAILED_STARTS) close('upstream_error');
    else schedule(BACKOFF_MS * failures);
  };

  function launch(first: boolean): void {
    let r: RecognitionLike;
    try {
      r = new deps.Ctor();
      r.continuous = true;
      r.interimResults = true;
      r.lang = deps.lang;
      r.maxAlternatives = 1;
    } catch (e) {
      if (first) throw errorOf(e);
      failed();
      return;
    }
    rec = r;
    heard = false;
    finalUpTo = 0;
    partial = '';
    const mine = () => rec === r;
    const onHear = () => {
      if (!mine() || heard) return;
      heard = true;
      failures = 0;
      clearTimeout(graceTimer);
      emit('listening');
    };
    r.onstart = onHear;
    r.onaudiostart = onHear;
    r.onresult = (e) => {
      if (!mine()) return;
      onHear();
      const results = e.results;
      let live = '';
      for (let i = Math.min(e.resultIndex, finalUpTo); i < results.length; i++) {
        const res = results[i];
        const text = res?.[0]?.transcript ?? '';
        if (res?.isFinal) {
          if (i >= finalUpTo) {
            finalUpTo = i + 1;
            partial = '';
            const t = text.trim();
            if (t) finalOut(t);
          }
        } else if (i >= finalUpTo) {
          live = live ? `${live} ${text.trim()}` : text.trim();
        }
      }
      partial = live;
      partialOut(live);
    };
    r.onerror = (e) => {
      if (!mine()) return;
      const code = e?.error ?? 'unknown';
      if (IGNORED_CODES.has(code)) return;
      if (REFUSED_CODES.has(code)) refuse(code);
      // Anything else: `end` follows and decides whether to try again.
    };
    r.onend = () => {
      if (!mine()) return;
      rec = null;
      flushPartial();
      if (!want) {
        emit('idle', 'stopped');
        flushWaiters();
        return;
      }
      if (paused) return;
      if (heard) schedule(RESTART_MS);
      else failed();
    };
    try {
      r.start();
    } catch (e) {
      rec = null;
      if (first) throw errorOf(e);
      failed();
      return;
    }
    if (first) {
      clearTimeout(graceTimer);
      graceTimer = setTimeout(() => {
        if (want && !heard && state === 'starting') close('upstream_error');
      }, START_GRACE_MS);
    }
  }

  // The device's voice speaks: stop hearing it, and listen again when it ends.
  deps.hold?.subscribe(() => {
    if (!want) return;
    const speaking = deps.hold!.speaking();
    if (speaking && !paused) {
      paused = true;
      clearTimeout(restartTimer);
      partial = '';
      detach('abort');
      emit('paused');
    } else if (!speaking && paused) {
      paused = false;
      schedule(RESUME_MS);
    }
  });

  return {
    kind: 'browser',
    start() {
      if (refused) return Promise.reject(Object.assign(new Error('Speech recognition is not allowed here.'), { code: 'not_granted' }));
      // A session still open is ended quietly first: one recognition at a time.
      clearTimeout(restartTimer);
      clearTimeout(graceTimer);
      detach('abort');
      flushWaiters();
      want = true;
      paused = false;
      failures = 0;
      state = 'idle';
      try {
        launch(true);
      } catch (e) {
        want = false;
        return Promise.reject(e);
      }
      emit('starting');
      return Promise.resolve();
    },
    stop() {
      if (!want && !rec) {
        emit('idle', 'stopped');
        return Promise.resolve();
      }
      want = false;
      paused = false;
      clearTimeout(restartTimer);
      clearTimeout(graceTimer);
      if (!rec) {
        flushPartial();
        emit('idle', 'stopped');
        flushWaiters();
        return Promise.resolve();
      }
      const r = rec;
      return new Promise<void>((resolve) => {
        stopWaiters.push(resolve);
        try {
          r.stop();
        } catch {
          /* ended already */
        }
        // A stop that never ends: the last words are kept and the session is closed anyway.
        setTimeout(() => {
          if (rec !== r) return;
          flushPartial();
          close('stopped');
        }, STOP_MS);
      });
    },
    subscribe(events) {
      subs.add(events);
      return () => void subs.delete(events);
    },
    isOpen: () => want,
  };
}
