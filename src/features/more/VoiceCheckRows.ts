/**
 * The Voice check (`/voicecheck`): what each path of the microphone and the voice did in this view,
 * as rows he can read and copy to us. Pure: the screen runs the check and fills a `VoiceCheckResult`.
 */

export type StepState = 'waiting' | 'running';

/** What host dictation did. */
export type MicResult =
  | { kind: 'absent' }
  | { kind: 'started'; how: string; ms: number }
  | { kind: 'threw'; message: string }
  | { kind: 'silent' };

/** What the browser's own speech recognition did with a start. */
export type RecognitionResult =
  | { kind: 'absent' }
  /** Host dictation is offered: the browser's is never run beside it. */
  | { kind: 'skipped' }
  /** Refused earlier in this page; not tried again. */
  | { kind: 'flagged'; code: string }
  | { kind: 'started'; ms: number }
  | { kind: 'refused'; code: string }
  | { kind: 'errored'; code: string }
  | { kind: 'silent' };

/** What the platform voice did with "Voice check one." */
export type TtsResult =
  | { kind: 'absent' }
  | { kind: 'started'; ms: number }
  /** Resolved without ever reporting that it spoke. */
  | { kind: 'resolved'; ms: number }
  | { kind: 'threw'; message: string }
  | { kind: 'silent' };

/** What the browser's voice (`speechSynthesis`) did with "Voice check two." */
export type SynthResult =
  | { kind: 'absent' }
  | { kind: 'ended'; voices: number; ms: number }
  | { kind: 'started'; voices: number }
  | { kind: 'errored'; voices: number; code: string; started: boolean }
  | { kind: 'silent'; voices: number };

export interface VoiceCheckResult {
  ua: string;
  mic: MicResult | StepState;
  /** Optional so results made before this row existed still read. */
  recognition?: RecognitionResult | StepState;
  tts: TtsResult | StepState;
  synth: SynthResult | StepState;
  /** A programmatic focus inside the tap made the text box the active element. */
  focus: boolean | StepState;
}

export interface VoiceCheckRow {
  label: string;
  value: string;
  /** The path works (true), does not (false), or there is nothing to say yet (null). */
  ok: boolean | null;
}

export const VOICE_CHECK_START = (ua: string): VoiceCheckResult => ({
  ua,
  mic: 'waiting',
  recognition: 'waiting',
  tts: 'waiting',
  synth: 'waiting',
  focus: 'waiting',
});

/** The platform in plain words, from the user agent. */
export function platformWords(ua: string): string {
  const ios = /\b(iPhone|iPad|iPod)\b/.exec(ua);
  const ipadOs = !ios && /Macintosh/.test(ua) && /Mobile\//.test(ua);
  if (ios || ipadOs) {
    const v = /OS (\d+)[._](\d+)/.exec(ua);
    const device = ios ? ios[1] : 'iPad';
    const version = v ? ` (iOS ${v[1]}.${v[2]})` : '';
    // Safari says "Safari/"; an app's web view (the Claude app among them) usually does not.
    const where = /CriOS/.test(ua) ? 'Chrome' : /FxiOS/.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : "an app's web view";
    return `${device}${version}, ${where}`;
  }
  const android = /Android (\d+)/.exec(ua);
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'a browser';
  const app = /Electron\//.test(ua) ? 'the desktop app' : browser;
  if (android) return `Android ${android[1]}, ${app}`;
  if (/Windows/.test(ua)) return `Windows, ${app}`;
  if (/Macintosh|Mac OS X/.test(ua)) return `Mac, ${app}`;
  if (/Linux/.test(ua)) return `Linux, ${app}`;
  return app === 'a browser' ? 'Unknown device' : app;
}

const secs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);

function step(s: StepState): VoiceCheckRow['value'] {
  return s === 'running' ? 'Checking' : 'Not checked yet';
}

export function voiceCheckRows(r: VoiceCheckResult): VoiceCheckRow[] {
  const rows: VoiceCheckRow[] = [{ label: 'Device', value: platformWords(r.ua), ok: null }];

  const m = r.mic;
  rows.push({
    label: 'Microphone (Claude page)',
    ...(typeof m === 'string'
      ? { value: step(m), ok: null }
      : m.kind === 'absent'
        ? { value: 'Not offered in this view', ok: false }
        : m.kind === 'started'
          ? { value: `Offered. Started (${m.how}, after ${secs(m.ms)}), then stopped`, ok: true }
          : m.kind === 'threw'
            ? { value: `Offered. Start failed: ${m.message}`, ok: false }
            : { value: 'Offered. Nothing in 1.5 s, then stopped', ok: false }),
  });

  const g = r.recognition;
  if (g !== undefined) rows.push({
    label: 'Browser speech recognition',
    ...(typeof g === 'string'
      ? { value: step(g), ok: null }
      : g.kind === 'absent'
        ? { value: 'Not in this browser', ok: false }
        : g.kind === 'skipped'
          ? { value: 'Present. Not tried: the Claude page microphone is offered', ok: null }
          : g.kind === 'flagged'
            ? { value: `Present. Refused earlier on this page: ${g.code}`, ok: false }
            : g.kind === 'started'
              ? { value: `Present. Started after ${secs(g.ms)}, then stopped`, ok: true }
              : g.kind === 'refused'
                ? { value: `Present. Refused: ${g.code}`, ok: false }
                : g.kind === 'errored'
                  ? { value: `Present. Start failed: ${g.code}`, ok: false }
                  : { value: 'Present. Nothing in 1.5 s, then stopped', ok: false }),
  });

  const t = r.tts;
  rows.push({
    label: "Claude's voice",
    ...(typeof t === 'string'
      ? { value: step(t), ok: null }
      : t.kind === 'absent'
        ? { value: 'Not offered in this view', ok: false }
        : t.kind === 'started'
          ? { value: `Offered. Started speaking after ${secs(t.ms)}`, ok: true }
          : t.kind === 'resolved'
            ? { value: `Offered. Finished after ${secs(t.ms)} without saying it spoke`, ok: true }
            : t.kind === 'threw'
              ? { value: `Offered. Speak failed: ${t.message}`, ok: false }
              : { value: 'Offered. Nothing in 2 s', ok: false }),
  });

  const s = r.synth;
  const n = (k: number) => `${k} ${k === 1 ? 'voice' : 'voices'}`;
  rows.push({
    label: "Device's voice",
    ...(typeof s === 'string'
      ? { value: step(s), ok: null }
      : s.kind === 'absent'
        ? { value: 'Not in this browser', ok: false }
        : s.kind === 'ended'
          ? { value: `Present, ${n(s.voices)}. Spoke and ended after ${secs(s.ms)}`, ok: true }
          : s.kind === 'started'
            ? { value: `Present, ${n(s.voices)}. Started, did not end in time`, ok: true }
            : s.kind === 'errored'
              ? { value: `Present, ${n(s.voices)}. ${s.started ? 'Started, then' : 'Did not start:'} error ${s.code}`, ok: s.started }
              : { value: `Present, ${n(s.voices)}. Did not start in 2 s`, ok: false }),
  });

  const f = r.focus;
  rows.push({
    label: 'Text box focus',
    ...(typeof f === 'string'
      ? { value: step(f), ok: null }
      : f
        ? { value: 'Focused inside the tap', ok: true }
        : { value: 'Did not take focus', ok: false }),
  });
  return rows;
}

const done = <T extends { kind: string }>(x: T | StepState): x is T => typeof x !== 'string';

/** The check has an answer for every row. */
export function voiceCheckDone(r: VoiceCheckResult): boolean {
  return done(r.mic) && (r.recognition === undefined || done(r.recognition)) && done(r.tts) && done(r.synth) && typeof r.focus === 'boolean';
}

/** One sentence: which path Chronicle uses here for the microphone and for the voice. */
export function voiceCheckVerdict(r: VoiceCheckResult): string | null {
  if (!voiceCheckDone(r)) return null;
  const mic = r.mic as MicResult;
  const tts = r.tts as TtsResult;
  const synth = r.synth as SynthResult;
  const rec = r.recognition;
  const micPath =
    mic.kind === 'started'
      ? 'the microphone of the Claude page'
      : rec && typeof rec !== 'string' && rec.kind === 'started'
        ? "the browser's speech recognition (tap the mic once to talk hands-free)"
        : r.focus === true
        ? "your keyboard's microphone (tap the mic, then the keyboard's mic key)"
        : 'typing, since the text box did not take focus';
  const ttsOk = tts.kind === 'started' || tts.kind === 'resolved';
  const synthOk = synth.kind === 'ended' || synth.kind === 'started' || (synth.kind === 'errored' && synth.started);
  const voicePath = ttsOk ? "Claude's voice" : synthOk ? "the device's voice" : 'no voice, so answers are shown only';
  return `Here Chronicle listens through ${micPath}, and reads answers with ${voicePath}.`;
}

/** The rows as plain text, to paste into a message. */
export function voiceCheckText(r: VoiceCheckResult): string {
  const lines = ['Chronicle voice check', ...voiceCheckRows(r).map((row) => `${row.label}: ${row.value}`)];
  const verdict = voiceCheckVerdict(r);
  if (verdict) lines.push(verdict);
  lines.push(`User agent: ${r.ua}`);
  return lines.join('\n');
}
