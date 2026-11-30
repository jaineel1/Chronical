/**
 * The browser's own voice (`window.speechSynthesis`), for the answers the host's voice cannot say:
 * the host will not speak while its microphone is open, so a hands-free conversation and "Hey Claude"
 * speak with this one, and so do views where the host has no voice at all (Safari, the iPhone).
 *
 * It needs no permission, only a user gesture in the frame first. Whether it works inside the
 * claude.ai iframe on every device is not known, so `works` says what was seen: null until an
 * utterance has really started (true), or errored or never started within `START_MS` (false). Callers
 * always show the answer; speech is on top. Injectable (`setBrowserVoice`) so tests can fake it.
 * Also here: two very short WebAudio sounds for the hands-free conversation (`getCues`).
 */

/** The parts of a `SpeechSynthesisVoice` used here. */
export interface SynthVoice {
  name: string;
  lang: string;
  voiceURI: string;
  default?: boolean;
}

/** The parts of a `SpeechSynthesisUtterance` used here. */
export interface SynthUtterance {
  text: string;
  volume: number;
  rate: number;
  voice: SynthVoice | null;
  onstart: ((e: unknown) => void) | null;
  onend: ((e: unknown) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
}

/** The parts of `window.speechSynthesis` used here. */
export interface Synth {
  speak(u: SynthUtterance): void;
  cancel(): void;
  getVoices(): SynthVoice[];
  addEventListener?(type: 'voiceschanged', fn: () => void): void;
  /** Older WebKit has only the property. */
  onvoiceschanged?: (() => void) | null;
  /** iOS pauses the queue while the page is hidden; this picks it up again. */
  resume?(): void;
}

/** The parts of `document` used here: a hidden page pauses the queue on iOS. */
export interface SynthDoc {
  visibilityState: string;
  addEventListener(type: 'visibilitychange', fn: () => void): void;
}

export interface DeviceVoiceOption {
  id: string;
  name: string;
  lang: string;
}

export interface BrowserVoiceState {
  /** null until known; true once an utterance really started; false when one errored or never started. */
  works: boolean | null;
  speaking: boolean;
  /** The voices worth offering (English ones when there are any), in the device's order. */
  voices: DeviceVoiceOption[];
  /** The voice in use; null for the device's default. */
  voiceId: string | null;
}

export interface BrowserVoice {
  state(): BrowserVoiceState;
  subscribe(fn: () => void): () => void;
  /** Call inside a press: a silent utterance, so later ones may speak (iOS, Chrome's activation rule). */
  unlock(): void;
  /** Say this after whatever is queued, one utterance per sentence, at `rate` (1 when left out). */
  speak(text: string, opts?: { rate?: number }): void;
  /** Stop speaking and drop everything queued. */
  cancel(): void;
  /** Use this voice from now on, and remember it. */
  setVoice(id: string): void;
}

/** An utterance that has not started this long after it was queued (with nothing ahead of it) never will. */
export const START_MS = 2000;
export const DEVICE_VOICE_KEY = 'chronicle.voice.device';

/** The voice to use when the player has not picked one: English, Natural, then Google, then Samantha or Daniel. */
export function pickDefaultVoice(voices: readonly SynthVoice[]): SynthVoice | undefined {
  const en = voices.filter((v) => /^en\b|^en[-_]/i.test(v.lang));
  return (
    en.find((v) => /natural/i.test(v.name)) ??
    en.find((v) => /google/i.test(v.name)) ??
    en.find((v) => /samantha|daniel/i.test(v.name)) ??
    en.find((v) => v.default) ??
    en[0]
  );
}

/** A piece longer than this is cut at a comma or a space: iOS cuts an utterance off after about 15 seconds. */
export const MAX_UTTERANCE_CHARS = 180;

/** Cut one long sentence into pieces of at most `max` characters, at a comma or semicolon when there is one, else a space. */
export function chunksOf(sentence: string, max = MAX_UTTERANCE_CHARS): string[] {
  const out: string[] = [];
  let rest = sentence.trim();
  while (rest.length > max) {
    const head = rest.slice(0, max + 1);
    let cut = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '));
    if (cut < max / 3) cut = head.lastIndexOf(' ');
    else cut += 1;
    if (cut < max / 3) cut = max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** One utterance per sentence: short ones start sooner and do not hit the browsers' long-utterance bugs. */
export function sentencesOf(text: string): string[] {
  return text
    .split(/(?<=[.!?…]["'”’)\]]*)\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function safeStore(): Store | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

export interface BrowserVoiceDeps {
  synth: Synth;
  utter: (text: string) => SynthUtterance;
  store?: Store;
  /** The page: while it is hidden a silent queue is not a broken voice, and on return the queue is resumed. */
  doc?: SynthDoc;
  /** Leave a tick between a cancel and the next speak (iOS drops a speak that follows a cancel at once). */
  tickAfterCancel?: boolean;
}

export function createBrowserVoice(deps: BrowserVoiceDeps): BrowserVoice {
  const { synth, utter } = deps;
  const store = deps.store ?? safeStore();
  const subs = new Set<() => void>();
  let works: boolean | null = null;
  let speaking = false;
  let all: SynthVoice[] = [];
  let picked: string | null = null;
  try {
    picked = store?.getItem(DEVICE_VOICE_KEY) ?? null;
  } catch {
    picked = null;
  }
  let snap: BrowserVoiceState = { works, speaking, voices: [], voiceId: null };
  /** Counts cancels: events of utterances queued before the last one are ignored. */
  let gen = 0;
  let pending = 0;
  let startedInBatch = false;
  let startTimer: ReturnType<typeof setTimeout> | undefined;
  let unlocked = false;
  /** When the last silent unlock went out, and whether it is still out. */
  let unlockAt = -Infinity;
  let unlockOut = false;
  /** Utterances in flight, held so the browser does not drop them (and their events) early. */
  const live = new Set<SynthUtterance>();
  /** A cancel happened in this tick: speaks wait for the next one. */
  let justCancelled = false;
  let deferred: SynthUtterance[] = [];
  const hidden = () => deps.doc?.visibilityState === 'hidden';

  const offered = (): SynthVoice[] => {
    const en = all.filter((v) => /^en\b|^en[-_]/i.test(v.lang));
    return en.length ? en : all;
  };
  const chosen = (): SynthVoice | undefined => all.find((v) => v.voiceURI === picked) ?? pickDefaultVoice(all);

  const emit = () => {
    snap = {
      works,
      speaking,
      voices: offered().map((v) => ({ id: v.voiceURI, name: v.name, lang: v.lang })),
      voiceId: chosen()?.voiceURI ?? null,
    };
    subs.forEach((fn) => fn());
  };

  const loadVoices = () => {
    try {
      all = synth.getVoices() ?? [];
    } catch {
      all = [];
    }
    emit();
  };
  loadVoices();
  // Empty until this fires on iOS and Chrome: meanwhile utterances go out with no voice set (the default).
  if (typeof synth.addEventListener === 'function') synth.addEventListener('voiceschanged', loadVoices);
  else if ('onvoiceschanged' in synth) synth.onvoiceschanged = loadVoices;
  deps.doc?.addEventListener('visibilitychange', () => {
    if (deps.doc?.visibilityState !== 'visible' || pending === 0) return;
    try {
      synth.resume?.();
    } catch {
      /* the next answer starts a fresh queue */
    }
  });

  const hold = (u: SynthUtterance) => live.add(u);
  const release = (u: SynthUtterance) => live.delete(u);
  const send = (u: SynthUtterance) => {
    hold(u);
    if (justCancelled) deferred.push(u);
    else synth.speak(u);
  };

  const clearStart = () => {
    if (startTimer !== undefined) clearTimeout(startTimer);
    startTimer = undefined;
  };

  const settle = () => {
    if (pending > 0) return;
    pending = 0;
    startedInBatch = false;
    clearStart();
    if (speaking) {
      speaking = false;
      emit();
    }
  };

  const cancel = () => {
    gen++;
    const busy = pending > 0 || speaking;
    pending = 0;
    clearStart();
    startedInBatch = false;
    deferred = [];
    live.clear();
    try {
      // Only when something of ours is queued: a cancel would also kill the silent unlock utterance.
      if (busy) {
        synth.cancel();
        if (deps.tickAfterCancel) {
          justCancelled = true;
          setTimeout(() => {
            justCancelled = false;
            const out = deferred;
            deferred = [];
            for (const u of out) {
              try {
                synth.speak(u);
              } catch {
                failed();
              }
            }
          }, 0);
        }
      }
    } catch {
      /* nothing to stop */
    }
    if (speaking) {
      speaking = false;
      emit();
    }
  };

  const failed = () => {
    if (works !== false) {
      works = false;
      emit();
    }
  };

  return {
    state: () => snap,
    subscribe(fn) {
      subs.add(fn);
      return () => void subs.delete(fn);
    },
    unlock() {
      if (unlocked) {
        // Every later press: one more empty utterance, so iOS keeps the voice unlocked. Not while ours speak.
        const now = Date.now();
        if (pending > 0 || speaking || unlockOut || now - unlockAt < 50) return;
        unlockAt = now;
        try {
          const u = utter('');
          u.volume = 0;
          unlockOut = true;
          const off = () => {
            unlockOut = false;
            release(u);
          };
          u.onend = off;
          u.onerror = off;
          hold(u);
          synth.speak(u);
          // An empty utterance may fire nothing at all: do not wait on it for ever.
          setTimeout(off, START_MS);
        } catch {
          unlockOut = false;
        }
        return;
      }
      unlocked = true;
      unlockAt = Date.now();
      try {
        const u = utter('Ready');
        u.volume = 0;
        let started = false;
        let interrupted = false;
        u.onstart = () => {
          started = true;
          if (works !== true) {
            works = true;
            emit();
          }
        };
        u.onerror = (e) => {
          release(u);
          if (e?.error === 'interrupted' || e?.error === 'canceled') interrupted = true;
          else if (!started) failed();
        };
        u.onend = () => release(u);
        hold(u);
        synth.speak(u);
        // Cut off by a cancel before it could start says nothing either way: the first real answer decides.
        setTimeout(() => {
          if (!started && !interrupted && works === null) failed();
        }, START_MS);
      } catch {
        failed();
      }
    },
    speak(text, opts = {}) {
      const rate = typeof opts.rate === 'number' && Number.isFinite(opts.rate) ? Math.min(1.5, Math.max(0.7, opts.rate)) : 1;
      const parts = sentencesOf(text).flatMap((p) => chunksOf(p));
      if (!parts.length) return;
      const mine = gen;
      const voice = chosen() ?? null;
      if (pending === 0) {
        startedInBatch = false;
        clearStart();
        const arm = (): ReturnType<typeof setTimeout> =>
          setTimeout(() => {
            startTimer = undefined;
            if (gen !== mine || startedInBatch) return;
            // A hidden page holds the queue: that says nothing about the voice. Look again later.
            if (hidden()) {
              startTimer = arm();
              return;
            }
            // Queued and silent: this device's voice does not work here. Drop the queue; the answer is on screen.
            failed();
            cancel();
          }, START_MS);
        startTimer = arm();
      }
      for (const part of parts) {
        let u: SynthUtterance;
        try {
          u = utter(part);
        } catch {
          failed();
          return;
        }
        u.voice = voice;
        u.volume = 1;
        u.rate = rate;
        let started = false;
        u.onstart = () => {
          if (gen !== mine) return;
          started = true;
          startedInBatch = true;
          clearStart();
          const changed = works !== true || !speaking;
          works = true;
          speaking = true;
          if (changed) emit();
        };
        u.onend = () => {
          release(u);
          if (gen !== mine) return;
          pending--;
          settle();
        };
        u.onerror = (e) => {
          release(u);
          if (gen !== mine) return;
          pending--;
          if (!started && e?.error !== 'interrupted' && e?.error !== 'canceled') failed();
          settle();
        };
        pending++;
        try {
          send(u);
        } catch {
          release(u);
          pending--;
          failed();
          settle();
          return;
        }
      }
    },
    cancel,
    setVoice(id) {
      picked = id;
      try {
        store?.setItem(DEVICE_VOICE_KEY, id);
      } catch {
        /* lasts for this visit only */
      }
      emit();
    },
  };
}

/* ------------------------------------------------------------------ */
/* Sounds                                                              */
/* ------------------------------------------------------------------ */

export type CueKind = 'taken' | 'ready';

export interface Cues {
  /** Call inside a press: browsers start audio only after one. */
  unlock(): void;
  play(kind: CueKind): void;
}

type AudioCtor = new () => AudioContext;

/** Two quiet blips made with WebAudio: one when an utterance is taken, two rising when Claude listens again. */
export function createCues(Ctor: AudioCtor): Cues {
  let ctx: AudioContext | null = null;
  const context = (): AudioContext | null => {
    try {
      ctx ??= new Ctor();
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
      return ctx;
    } catch {
      return null;
    }
  };
  const blip = (c: AudioContext, freq: number, at: number, len: number) => {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.05, at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + len);
    osc.connect(gain).connect(c.destination);
    osc.start(at);
    osc.stop(at + len + 0.02);
  };
  return {
    unlock: () => void context(),
    play(kind) {
      const c = context();
      if (!c) return;
      try {
        const t = c.currentTime;
        if (kind === 'taken') blip(c, 660, t, 0.07);
        else {
          blip(c, 520, t, 0.06);
          blip(c, 780, t + 0.08, 0.07);
        }
      } catch {
        /* no sound, nothing lost */
      }
    },
  };
}

const SILENT: Cues = { unlock: () => undefined, play: () => undefined };

/* ------------------------------------------------------------------ */
/* One per page                                                        */
/* ------------------------------------------------------------------ */

let voice: BrowserVoice | null | undefined;
let cues: Cues | undefined;
let armed = false;

/** The first press anywhere in the page unlocks the voice and the sounds. */
function armGesture(): void {
  if (armed || typeof window === 'undefined') return;
  armed = true;
  const onGesture = () => {
    voice?.unlock();
    cues?.unlock();
    window.removeEventListener('pointerdown', onGesture, true);
    window.removeEventListener('keydown', onGesture, true);
  };
  window.addEventListener('pointerdown', onGesture, true);
  window.addEventListener('keydown', onGesture, true);
}

/** The browser's voice, or null where there is none (jsdom, some webviews). */
export function getBrowserVoice(): BrowserVoice | null {
  if (voice !== undefined) return voice;
  const w = typeof window === 'undefined' ? undefined : (window as Window & { SpeechSynthesisUtterance?: new (text: string) => SpeechSynthesisUtterance });
  const synth = w?.speechSynthesis;
  const Utterance = w?.SpeechSynthesisUtterance;
  voice =
    synth && Utterance
      ? createBrowserVoice({
          synth: synth as unknown as Synth,
          utter: (text) => new Utterance(text) as unknown as SynthUtterance,
          doc: typeof document === 'undefined' ? undefined : document,
          tickAfterCancel: true,
        })
      : null;
  getCues();
  armGesture();
  return voice;
}

/** The sounds, or silence where WebAudio is missing. */
export function getCues(): Cues {
  if (cues) return cues;
  const w = typeof window === 'undefined' ? undefined : (window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor });
  const Ctor = w?.AudioContext ?? w?.webkitAudioContext;
  cues = Ctor ? createCues(Ctor) : SILENT;
  return cues;
}

/** For tests: put a fake in place (null for none), or `undefined` to read the page again. */
export function setBrowserVoice(next: BrowserVoice | null | undefined, nextCues?: Cues): void {
  voice = next;
  cues = nextCues;
}
