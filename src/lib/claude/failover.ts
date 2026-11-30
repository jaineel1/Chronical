/**
 * Fail-over for the microphone and the voice of the claude.ai build. In some views (the Claude iPhone
 * app) a capability is offered and then does nothing: `start()` resolves and no word ever comes, or
 * `speak()` never starts. Nothing here may fail silently, so each start is watched (`watchStart`), and a
 * start that throws or shows no sign of life in time marks the capability dead for the rest of the
 * page's life (`killMic`, `killHostVoice`). The screens read the flags and switch to the next path:
 * keyboard talk for the microphone, the browser's voice (then text only) for speech. A sign of life that
 * arrives after the timeout revives the capability for the next press (`reviveMic`).
 */

/** Wait this long for host dictation to show it listens (a state change, a partial, a final). */
export const MIC_START_MS = 1500;
/** Wait this long for the platform voice to report it is speaking (or to finish). */
export const TTS_START_MS = 2000;

export const MIC_FAILOVER_NOTE = "The microphone did not start here. Tap the mic again to talk with your keyboard's microphone.";
export const NO_VOICE_NOTE = 'No voice in this view. Answers are shown.';

export type StartOutcome = { kind: 'started' } | { kind: 'threw'; message: string; code?: string } | { kind: 'silent' };

/** One signal from the capability after the start: `true` is a sign of life, a string is a failure reason. */
export type StartSignal = true | { failed: string };

export interface WatchOptions {
  /** Starts the capability. Called synchronously, inside the caller's press. */
  begin(): unknown;
  /** Listen for signs; returns the unsubscribe. Subscribed before `begin` runs. */
  listen?(signal: (s: StartSignal) => void): () => void;
  /** A resolved `begin()` promise counts as a sign of life (the platform voice resolves once spoken). */
  resolvedIsSign?: boolean;
  timeoutMs: number;
}

export interface Watched {
  /** What happened first: started, threw (or rejected, or reported a failure), or nothing in time. */
  outcome: Promise<StartOutcome>;
  /** What `begin()` returned, as a promise (rejections are not swallowed here). */
  done: Promise<unknown>;
}

function messageOf(e: unknown): string {
  if (e instanceof Error && e.message) return e.message;
  const m = (e as { message?: unknown } | null)?.message;
  if (typeof m === 'string' && m) return m;
  const c = (e as { code?: unknown } | null)?.code;
  if (typeof c === 'string' && c) return c;
  return typeof e === 'string' && e ? e : 'unknown error';
}

function codeOf(e: unknown): string | undefined {
  const c = (e as { code?: unknown } | null)?.code;
  return typeof c === 'string' ? c : undefined;
}

/** Start something and say how the start went. Pure apart from `setTimeout`; tests use fake timers. */
export function watchStart(opts: WatchOptions): Watched {
  let settle!: (o: StartOutcome) => void;
  let settled = false;
  const outcome = new Promise<StartOutcome>((resolve) => {
    settle = (o) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      unlisten?.();
      resolve(o);
    };
  });
  let unlisten: (() => void) | undefined;
  const timer = setTimeout(() => settle({ kind: 'silent' }), opts.timeoutMs);
  unlisten = opts.listen?.((s) => {
    if (s === true) settle({ kind: 'started' });
    else settle({ kind: 'threw', message: s.failed, code: s.failed });
  });
  if (settled) unlisten?.();
  let done: Promise<unknown>;
  try {
    done = Promise.resolve(opts.begin());
  } catch (e) {
    settle({ kind: 'threw', message: messageOf(e), code: codeOf(e) });
    done = Promise.reject(e);
  }
  done.then(
    () => {
      if (opts.resolvedIsSign) settle({ kind: 'started' });
    },
    (e: unknown) => settle({ kind: 'threw', message: messageOf(e), code: codeOf(e) }),
  );
  return { outcome, done };
}

/** Dictation state reasons that mean the microphone will not work in this view. */
export const DEAD_MIC_REASONS = new Set(['unavailable', 'not_granted', 'no_gesture']);
/** A failed start for one of these is passing: the microphone is not marked dead. */
export const PASSING_MIC_CODES = new Set(['rate_limited']);

/* ------------------------------------------------------------------ */
/* The page's flags                                                     */
/* ------------------------------------------------------------------ */

interface Flags {
  mic: string | null;
  hostVoice: string | null;
  /** The browser's own speech recognition was refused in this view (its error code), or null. */
  browserMic: string | null;
}

let flags: Flags = { mic: null, hostVoice: null, browserMic: null };
const subs = new Set<() => void>();
const emit = () => subs.forEach((fn) => fn());

export function subscribeFailover(fn: () => void): () => void {
  subs.add(fn);
  return () => void subs.delete(fn);
}

/** The current flags (a new object after each change, for `useSyncExternalStore`). */
export function failoverState(): Readonly<Flags> {
  return flags;
}

/** Host dictation does not work in this view: why, or null while it may. */
export function micDead(): string | null {
  return flags.mic;
}

export function hostVoiceDead(): string | null {
  return flags.hostVoice;
}

export function killMic(why: string): void {
  if (flags.mic !== null) return;
  flags = { ...flags, mic: why };
  emit();
}

/** A sign of life arrived after the microphone was given up: the next press may use it again. */
export function reviveMic(): void {
  if (flags.mic === null) return;
  flags = { ...flags, mic: null };
  emit();
}

export function killHostVoice(why: string): void {
  if (flags.hostVoice !== null) return;
  flags = { ...flags, hostVoice: why };
  emit();
}

/** The browser's speech recognition was refused here: why, or null while it may work. */
export function browserMicDead(): string | null {
  return flags.browserMic;
}

/** The browser's speech recognition is refused in this view (`not-allowed`, `service-not-allowed`...). */
export function killBrowserMic(why: string): void {
  if (flags.browserMic !== null) return;
  flags = { ...flags, browserMic: why };
  emit();
}

/** For tests. */
export function resetFailover(): void {
  flags = { mic: null, hostVoice: null, browserMic: null };
  emit();
}
