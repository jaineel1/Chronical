/**
 * The microphone and the voice of the claude.ai build, each wired once per page. The host's
 * `onPartial` / `onFinal` / `onState` only add listeners, so screens subscribe here instead and
 * unsubscribe when they leave; a screen opened twice never hears a phrase twice.
 */
import { createBrowserDictation, recognitionCtor, speechLang, type BrowserDictation } from './browserDictation';
import { getBrowserVoice } from './browserVoice';
import { browserMicDead } from './failover';
import { getDictation, getTts, isHosted } from './host';

export interface DictationEvents {
  /** A live guess that replaces the last one. */
  onPartial?(text: string): void;
  /** A settled phrase, to append. */
  onFinal?(text: string): void;
  onState?(state: string, reason?: string): void;
}

export interface DictationHub {
  /** Call straight from a tap or key press, with nothing awaited before it. */
  start(): Promise<void>;
  stop(): Promise<void>;
  subscribe(events: DictationEvents): () => void;
  /** Whose microphone: the host's dictation, or the browser's own speech recognition. Absent means the host's. */
  kind?: 'host' | 'browser';
}

export interface TtsHub {
  speak(text: string, opts?: { voice?: string; rate?: number }): Promise<void>;
  /** Change the speed of what is being read now, where the host offers it; a no-op elsewhere. */
  setRate(rate: number): void;
  stop(): void;
  subscribe(onState: (state: string, reason?: string) => void): () => void;
}

/** The voices the host offers; the first is its default. */
export const VOICES = ['buttery', 'airy', 'glassy', 'rounded'] as const;
export type VoiceName = (typeof VOICES)[number];

/** The speeds the host takes; the device voice is held to the same range. */
export const MIN_RATE = 0.7;
export const MAX_RATE = 1.5;
/** Answers are read a little faster than normal unless he picks otherwise. */
export const DEFAULT_RATE = 1.25;

export function clampRate(rate: number): number {
  return Number.isFinite(rate) ? Math.min(MAX_RATE, Math.max(MIN_RATE, rate)) : 1;
}

/** One call's worth of speech. */
export const SPEAK_MAX_CHARS = 2000;

let dictation: Promise<DictationHub | null> | null = null;
let hostDictation: Promise<DictationHub | null> | null = null;
let browserDictation: BrowserDictation | null = null;
let tts: Promise<TtsHub | null> | null = null;

/**
 * The microphone the app listens with. The host's dictation where it offers one (exactly as before);
 * otherwise, in the claude.ai build, the browser's own speech recognition when the browser has it and it
 * was not refused in this view; otherwise null (keyboard talk). Never both.
 */
export function getDictationHub(): Promise<DictationHub | null> {
  dictation ??= getHostDictationHub().then((h) => h ?? (isHosted() ? getBrowserDictationHub() : null));
  return dictation;
}

/** The browser's speech recognition as a hub, or null where the browser has none or refused it here. */
export function getBrowserDictationHub(): BrowserDictation | null {
  if (browserDictation) return browserDictation;
  const Ctor = recognitionCtor();
  if (!Ctor || browserMicDead() !== null) return null;
  const voice = getBrowserVoice();
  browserDictation = createBrowserDictation({
    Ctor,
    lang: speechLang(typeof navigator === 'undefined' ? undefined : navigator.language),
    hold: voice ? { speaking: () => voice.state().speaking, subscribe: voice.subscribe } : null,
  });
  return browserDictation;
}

/** The host's dictation only (the Voice check tests it on its own). */
export function getHostDictationHub(): Promise<DictationHub | null> {
  hostDictation ??= getDictation().then((d) => {
    if (!d) return null;
    const subs = new Set<DictationEvents>();
    d.onPartial(({ text }) => subs.forEach((s) => s.onPartial?.(text)));
    d.onFinal(({ text }) => subs.forEach((s) => s.onFinal?.(text)));
    d.onState(({ state, reason }) => subs.forEach((s) => s.onState?.(state, reason)));
    const hub: DictationHub = {
      start: () => d.start(),
      stop: () => d.stop(),
      subscribe(events) {
        subs.add(events);
        return () => void subs.delete(events);
      },
    };
    return hub;
  });
  return hostDictation;
}

export function getTtsHub(): Promise<TtsHub | null> {
  tts ??= getTts().then((t) => {
    if (!t) return null;
    const subs = new Set<(state: string, reason?: string) => void>();
    t.onState(({ state, reason }) => subs.forEach((s) => s(state, reason)));
    return {
      speak: (text, opts) => t.speak(text.slice(0, SPEAK_MAX_CHARS), opts),
      setRate: (rate) => {
        try {
          if (typeof t.setRate === 'function') void t.setRate(clampRate(rate));
        } catch {
          /* the next piece is read at the new speed anyway */
        }
      },
      stop: () => void t.stop(),
      subscribe(onState) {
        subs.add(onState);
        return () => void subs.delete(onState);
      },
    };
  });
  return tts;
}

/** For tests: forget the wired capabilities. */
export function resetVoiceHubs(): void {
  dictation = null;
  hostDictation = null;
  browserDictation = null;
  tts = null;
}

/* ------------------------------------------------------------------ */
/* What is said aloud of an answer, sentence by sentence (pure)        */
/* ------------------------------------------------------------------ */

/** An answer as it should be spoken: the marks that shape it on screen are not read out. */
export function forSpeech(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, '')
    .replace(/(\*\*|__|\*|_|`)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

/** One piece as it is said: markdown gone, each line ended like a sentence, all on one line. */
export function speakable(piece: string): string {
  return forSpeech(piece)
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /[\p{L}\p{N}]/u.test(l))
    .map((l) => (/[.!?:;,…]["'”’)\]]*$/.test(l) ? l : `${l}.`))
    .join(' ');
}

/** A piece is at least this long, so short sentences ("Noted.") go out with the next one. */
export const SPEECH_MIN_PIECE = 24;
/** At most this much of one answer is said aloud. */
export const SPEECH_MAX_CHARS = 900;
export const DETAILS_ON_SCREEN = 'The details are on screen.';
export const REST_ON_SCREEN = 'The rest is on screen.';

/** How far the speech of one answer has got. */
export interface SpeechProgress {
  /** Characters of the answer (leading spaces trimmed) already handled. */
  at: number;
  /** Characters said so far. */
  chars: number;
  /** "The details are on screen." has been said for a code block or a table. */
  details: boolean;
  /** The cap was reached: nothing more of this answer is said. */
  capped: boolean;
}

export const SPEECH_START: SpeechProgress = { at: 0, chars: 0, details: false, capped: false };

/** The end of a sentence (followed by a space or a line break, so "7.5" is not one), or a line break. */
const BOUNDARY = /[.!?…]+[*_"'”’)\]]*(?=\s)|\n/g;
/** A code fence or a table row starting a later line: the prose before it is a piece of its own. */
const BLOCK_AHEAD = /\n[ \t]*(?:```|\|)/;

/**
 * Given how far the speech of an answer has got and the answer written so far, the complete pieces not
 * yet said, ready to speak, and the new progress. A piece ends at the end of a sentence or a line and is
 * at least `SPEECH_MIN_PIECE` characters; with `done` the rest is said too. Code blocks and tables are
 * not read: the first one is replaced by "The details are on screen." After `SPEECH_MAX_CHARS` the
 * speech ends with "The rest is on screen."
 */
export function nextSpeech(progress: SpeechProgress, text: string, done: boolean): { pieces: string[]; progress: SpeechProgress } {
  const src = text.trimStart();
  let at = Math.min(progress.at, src.length);
  let { chars, details, capped } = progress;
  const pieces: string[] = [];

  const say = (raw: string) => {
    if (capped) return;
    const spoken = speakable(raw);
    if (!spoken) return;
    if (chars + spoken.length > SPEECH_MAX_CHARS) {
      if (chars === 0) {
        const cut = spoken.slice(0, SPEECH_MAX_CHARS);
        const space = cut.lastIndexOf(' ');
        pieces.push(space > SPEECH_MAX_CHARS / 2 ? cut.slice(0, space) : cut);
      }
      pieces.push(REST_ON_SCREEN);
      capped = true;
      return;
    }
    pieces.push(spoken);
    chars += spoken.length;
  };
  const skip = () => {
    if (details) return;
    details = true;
    say(DETAILS_ON_SCREEN);
  };

  while (!capped) {
    const rest = src.slice(at);
    const lead = /^\s*/.exec(rest)![0].length;
    if (lead === rest.length) {
      if (done) at = src.length;
      break;
    }
    const body = rest.slice(lead);
    if (body.startsWith('```')) {
      const close = body.indexOf('```', 3);
      if (close < 0) {
        if (done) {
          skip();
          at = src.length;
        }
        break;
      }
      skip();
      at += lead + close + 3;
      continue;
    }
    if (body.startsWith('|')) {
      const nl = body.indexOf('\n');
      if (nl < 0) {
        if (done) {
          skip();
          at = src.length;
        }
        break;
      }
      skip();
      at += lead + nl + 1;
      continue;
    }
    const block = BLOCK_AHEAD.exec(body);
    const limit = block ? block.index : body.length;
    const scan = body.slice(0, limit);
    let cut: number | undefined;
    for (const m of scan.matchAll(BOUNDARY)) {
      const end = m.index + m[0].length;
      if (body.slice(0, end).trim().length >= SPEECH_MIN_PIECE) {
        cut = end;
        break;
      }
    }
    if (cut === undefined) {
      if (block || done) cut = limit;
      else break;
    }
    say(body.slice(0, cut));
    at += lead + cut;
  }
  if (capped) at = src.length;
  return { pieces, progress: { at, chars, details, capped } };
}
