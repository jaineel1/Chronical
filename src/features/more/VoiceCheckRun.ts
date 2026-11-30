/**
 * Runs the Voice check. `runVoiceCheck` must be called straight from his tap: the focus, the microphone
 * start and the silent unlock of the device's voice all happen before anything is awaited; the rest is
 * chained from them. The microphone is open for at most `MIC_START_MS` and stopped at once.
 * No model call. What fails here also marks the path dead for the page, as a failed press would.
 */
import { IGNORED_CODES, REFUSED_CODES, type RecognitionLike } from '@/lib/claude/browserDictation';
import { MIC_START_MS, TTS_START_MS, browserMicDead, killBrowserMic, killHostVoice, killMic, watchStart } from '@/lib/claude/failover';
import type { DictationHub, TtsHub } from '@/lib/claude/voice';
import type { MicResult, RecognitionResult, SynthResult, TtsResult, VoiceCheckResult } from './VoiceCheckRows';

/** The parts of the browser's speech API the check uses. */
export interface CheckSynth {
  speak(u: CheckUtterance): void;
  cancel(): void;
  getVoices(): unknown[];
}
export interface CheckUtterance {
  volume: number;
  onstart: ((e: unknown) => void) | null;
  onend: ((e: unknown) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
}

export interface VoiceCheckDeps {
  ua: string;
  /** The host's dictation only. */
  dictation: DictationHub | null;
  /** A new recognition object of the browser's own, or null where the browser has none. */
  recognition?: (() => RecognitionLike) | null;
  tts: TtsHub | null;
  synth: CheckSynth | null;
  utter: ((text: string) => CheckUtterance) | null;
  field: HTMLElement | null;
  activeElement(): Element | null;
  now(): number;
  /** Called with the result so far, after every step. */
  update(r: VoiceCheckResult): void;
}

/** Start the browser's recognition (synchronously, in the tap), watch it for `MIC_START_MS`, stop it. */
function checkRecognition(d: VoiceCheckDeps): Promise<RecognitionResult> {
  if (!d.recognition) return Promise.resolve({ kind: 'absent' });
  if (d.dictation) return Promise.resolve({ kind: 'skipped' });
  const flagged = browserMicDead();
  if (flagged) return Promise.resolve({ kind: 'flagged', code: flagged });
  const t0 = d.now();
  let rec: RecognitionLike;
  try {
    rec = d.recognition();
    rec.continuous = true;
    rec.interimResults = true;
  } catch (e) {
    return Promise.resolve({ kind: 'errored', code: e instanceof Error ? e.message : 'could not make one' });
  }
  return new Promise<RecognitionResult>((resolve) => {
    let settled = false;
    const finish = (res: RecognitionResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      rec.onstart = rec.onerror = rec.onend = rec.onresult = null;
      try {
        rec.abort();
      } catch {
        /* not running */
      }
      if (res.kind === 'refused') {
        killBrowserMic(res.code);
        killMic('not_granted');
      }
      resolve(res);
    };
    const timer = setTimeout(() => finish({ kind: 'silent' }), MIC_START_MS);
    const started = () => finish({ kind: 'started', ms: d.now() - t0 });
    rec.onstart = started;
    rec.onresult = started;
    rec.onerror = (e) => {
      const code = e?.error ?? 'unknown';
      if (IGNORED_CODES.has(code)) return;
      finish(REFUSED_CODES.has(code) ? { kind: 'refused', code } : { kind: 'errored', code });
    };
    rec.onend = () => finish({ kind: 'errored', code: 'ended without starting' });
    try {
      rec.start();
    } catch (e) {
      finish({ kind: 'errored', code: e instanceof Error ? e.name || e.message : 'start threw' });
    }
  });
}

/** How long the device's voice has to finish "Voice check two." once it started. */
export const SYNTH_END_MS = 6000;

/** The live utterance, kept from the garbage collector until the next check. */
let held: CheckUtterance | null = null;
/** For tests: the utterance the last check spoke. */
export const lastCheckUtterance = (): CheckUtterance | null => held;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function runVoiceCheck(d: VoiceCheckDeps): Promise<VoiceCheckResult> {
  let r: VoiceCheckResult = { ua: d.ua, mic: 'running', recognition: 'running', tts: 'waiting', synth: 'waiting', focus: 'running' };
  const set = (next: Partial<VoiceCheckResult>) => {
    r = { ...r, ...next };
    d.update(r);
  };

  // 1. Focus, inside the tap.
  let focused = false;
  try {
    d.field?.focus({ preventScroll: true });
    focused = !!d.field && d.activeElement() === d.field;
    d.field?.blur();
  } catch {
    focused = false;
  }
  r = { ...r, focus: focused };

  // 2. The device's voice: a silent utterance inside the tap, as Chronicle does on every press.
  try {
    if (d.synth && d.utter) {
      const u = d.utter('');
      u.volume = 0;
      d.synth.speak(u);
    }
  } catch {
    /* the real utterance below says what happens */
  }

  // 3. The microphone, inside the tap.
  const t0 = d.now();
  let how = 'a state change';
  const mic: Promise<MicResult> = d.dictation
    ? (() => {
        const hub = d.dictation;
        const w = watchStart({
          begin: () => hub.start(),
          listen: (sign) =>
            hub.subscribe({
              onPartial: () => {
                how = 'words heard';
                sign(true);
              },
              onFinal: () => {
                how = 'words heard';
                sign(true);
              },
              onState: (state, reason) => {
                if (state !== 'idle') {
                  how = `state ${state}`;
                  sign(true);
                } else if (reason && reason !== 'stopped' && reason !== 'viewer_stopped') sign({ failed: reason });
              },
            }),
          timeoutMs: MIC_START_MS,
        });
        return w.outcome.then(async (o): Promise<MicResult> => {
          await hub.stop().catch(() => undefined);
          if (o.kind === 'started') return { kind: 'started', how, ms: d.now() - t0 };
          killMic(o.kind === 'silent' ? 'silent' : o.message);
          return o.kind === 'threw' ? { kind: 'threw', message: o.message } : { kind: 'silent' };
        });
      })()
    : Promise.resolve({ kind: 'absent' });

  // 3b. The browser's own recognition, inside the tap too, and only where the host offers no dictation:
  // the two are never run together.
  const recognition = checkRecognition(d);
  d.update(r);

  return (async () => {
    set({ mic: await mic });
    set({ recognition: await recognition, tts: 'running' });

    // 4. Claude's voice: "Voice check one.", watched for two seconds.
    let ttsResult: TtsResult = { kind: 'absent' };
    if (d.tts) {
      const tts = d.tts;
      const s0 = d.now();
      let reported = false;
      const w = watchStart({
        begin: () => tts.speak('Voice check one.'),
        listen: (sign) =>
          tts.subscribe((state) => {
            if (state === 'speaking') {
              reported = true;
              sign(true);
            }
          }),
        resolvedIsSign: true,
        timeoutMs: TTS_START_MS,
      });
      const o = await w.outcome;
      if (o.kind === 'started') {
        ttsResult = reported ? { kind: 'started', ms: d.now() - s0 } : { kind: 'resolved', ms: d.now() - s0 };
        // Let it finish before the device's voice speaks (at most a few seconds).
        await Promise.race([w.done.catch(() => undefined), wait(4000)]);
      } else {
        killHostVoice(o.kind === 'silent' ? 'silent' : o.message);
        ttsResult = o.kind === 'threw' ? { kind: 'threw', message: o.message } : { kind: 'silent' };
      }
      try {
        tts.stop();
      } catch {
        /* not speaking */
      }
    }
    set({ tts: ttsResult, synth: 'running' });

    // 5. The device's voice: "Voice check two."
    let synthResult: SynthResult = { kind: 'absent' };
    if (d.synth && d.utter) {
      const synth = d.synth;
      let voices = 0;
      try {
        voices = synth.getVoices().length;
      } catch {
        voices = 0;
      }
      synthResult = await new Promise<SynthResult>((resolve) => {
        let started = false;
        const s0 = d.now();
        let u: CheckUtterance;
        try {
          u = d.utter!('Voice check two.');
        } catch (e) {
          resolve({ kind: 'errored', voices, code: e instanceof Error ? e.message : 'could not make one', started: false });
          return;
        }
        u.volume = 1;
        let endTimer: ReturnType<typeof setTimeout> | undefined;
        const startTimer = setTimeout(() => {
          if (!started) resolve({ kind: 'silent', voices });
        }, TTS_START_MS);
        u.onstart = () => {
          started = true;
          clearTimeout(startTimer);
          endTimer = setTimeout(() => resolve({ kind: 'started', voices }), SYNTH_END_MS);
        };
        u.onend = () => {
          clearTimeout(startTimer);
          clearTimeout(endTimer);
          resolve(started ? { kind: 'ended', voices, ms: d.now() - s0 } : { kind: 'errored', voices, code: 'ended without starting', started: false });
        };
        u.onerror = (e) => {
          clearTimeout(startTimer);
          clearTimeout(endTimer);
          resolve({ kind: 'errored', voices, code: e?.error ?? 'unknown', started });
        };
        try {
          synth.speak(u);
        } catch (e) {
          clearTimeout(startTimer);
          resolve({ kind: 'errored', voices, code: e instanceof Error ? e.message : 'speak threw', started: false });
        }
        // Held so the browser does not drop the utterance before its events.
        held = u;
      });
      if (synthResult.kind === 'silent') {
        try {
          synth.cancel();
        } catch {
          /* nothing queued */
        }
      }
    }
    set({ synth: synthResult });
    return r;
  })();
}
