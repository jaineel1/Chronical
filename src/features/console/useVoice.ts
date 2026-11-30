/**
 * The microphone and the speaker for the voice session.
 *
 * Three ways to listen. Chat (hands-free, the default where the browser has a voice): one press opens
 * the microphone for a whole conversation; each thing said is sent after a pause, listening goes on
 * while Claude thinks and speaks, and "goodbye" or a second press ends it. Talk (hands-free off): one
 * press opens the microphone, a pause after the last words sends them and closes it, and the answer is
 * spoken in Claude's voice. Wake: the microphone stays open and only what follows "Hey Claude" is taken.
 * The platform allows one microphone session of up to 60 minutes while the page is in view, and opening
 * it always needs the player's own press.
 *
 * Speaking. The platform's voice (Claude's) is refused while its microphone is open, so answers in chat
 * and wake mode are spoken with the browser's own voice (`browserVoice.ts`) when it works, and shown
 * only when it does not. While that voice speaks, and for `ECHO_TAIL_MS` after, what the microphone hears
 * is its echo and is dropped, except a stop command or "Hey Claude" with words (`echoDecision`).
 * Answers are spoken sentence by sentence as they stream (`nextSpeech`), on either voice.
 *
 * Nothing fails silently (`@/lib/claude/failover`): a microphone start that throws or shows no sign of
 * listening within `MIC_START_MS` marks host dictation dead for the page (`canListen` false, so the mic
 * button becomes keyboard talk), and a platform `speak` that throws or does not start within
 * `TTS_START_MS` hands that piece and the rest to the browser's voice for the page. With neither voice,
 * `voiceNote` says so once and nothing claims to speak.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getCues, type DeviceVoiceOption } from '@/lib/claude/browserVoice';
import {
  DEAD_MIC_REASONS,
  MIC_FAILOVER_NOTE,
  MIC_START_MS,
  NO_VOICE_NOTE,
  PASSING_MIC_CODES,
  TTS_START_MS,
  failoverState,
  killHostVoice,
  killMic,
  micDead,
  reviveMic,
  subscribeFailover,
  watchStart,
} from '@/lib/claude/failover';
import { useBrowserVoice, useDictationHub, useTtsHub } from '@/lib/claude/useHost';
import { DEFAULT_RATE, SPEECH_START, VOICES, clampRate, nextSpeech, type SpeechProgress, type VoiceName } from '@/lib/claude/voice';
import { AWAKE_MS, CHAT_SILENCE_MS, ECHO_TAIL_MS, SILENCE_MS, afterWake, echoDecision, isGoodbye, isStopCommand, joinHeard } from './wake';

export type MicMode = 'off' | 'talk' | 'chat' | 'wake';
/** Where a line said came from: a press-to-talk, a hands-free conversation, or "Hey Claude". */
export type HeardFrom = 'talk' | 'chat' | 'wake';
type Mode = MicMode | 'closing';

/** Longest wait for the microphone to say it has stopped before it is treated as stopped anyway. */
export const CLOSE_MS = 3000;

const END_NOTE: Record<string, string> = {
  time_limit: 'The microphone closes after 60 minutes. Press Speak to open it again.',
  hidden: 'Listening stopped when the page went out of view. Press Speak to open the microphone again.',
  not_granted: 'The microphone is not allowed for this page. Typing works the same.',
  unavailable: 'Dictation is not available in this view. Typing works the same.',
  rate_limited: 'The microphone is busy elsewhere. Try again in a moment.',
  upstream_error: 'The microphone or the speech service failed. Try again.',
  no_gesture: 'Press Speak yourself to open the microphone.',
};

const SPEAK_KEY = 'chronicle.voice.speak';
const NAME_KEY = 'chronicle.voice.name';
const HANDS_FREE_KEY = 'chronicle.voice.handsFree';
const SOUNDS_KEY = 'chronicle.voice.sounds';
const RATE_KEY = 'chronicle.voice.rate';

/** The stored voice speed, or the default (Fast, 1.25). */
function readRate(): number {
  const n = Number(readPref(RATE_KEY));
  return readPref(RATE_KEY) !== null && Number.isFinite(n) && n > 0 ? clampRate(n) : DEFAULT_RATE;
}

function readPref(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writePref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* the choice lasts for this visit only */
  }
}

/** The browser's own voice, as the settings show it. */
export interface DeviceVoice {
  /** The browser has a voice at all. */
  available: boolean;
  /** null until seen; true once it really spoke; false when it errored or never started. */
  works: boolean | null;
  voices: DeviceVoiceOption[];
  /** The voice in use; null for the device's default. */
  voiceId: string | null;
  setVoice(id: string): void;
}

export interface Voice {
  /** A microphone is offered in this view. */
  canListen: boolean;
  /** Replies can be read aloud in this view: Claude's voice, or the device's. */
  canSpeak: boolean;
  /** Claude's own voice (the platform's) is offered in this view. */
  hostVoice: boolean;
  mode: MicMode;
  /** The microphone is open and words are arriving. */
  live: boolean;
  /** Wake mode: the phrase was heard, the words now count. */
  awake: boolean;
  /** What is being heard, as it settles. */
  heard: string;
  /** Claude's voice or the device's is speaking. */
  speaking: boolean;
  speakOn: boolean;
  setSpeakOn(on: boolean): void;
  /** Claude's voice (the platform's). */
  voiceName: VoiceName;
  nextVoice(): void;
  /** The main microphone controls start a conversation that keeps listening (on), or take one thing (off). */
  handsFree: boolean;
  setHandsFree(on: boolean): void;
  device: DeviceVoice;
  /** How fast answers are read (1 normal, 1.25 fast, 1.5 faster), in both voices. Optional for fakes in tests. */
  rate?: number;
  setRate?(rate: number): void;
  /** The two short sounds of a hands-free conversation. */
  sounds: boolean;
  setSounds(on: boolean): void;
  /** An answer to a line asked now would be read aloud. */
  answersSpoken: boolean;
  /** Why listening ended, when the player did not end it. */
  note?: string;
  /** Forget `note` (keyboard talk started). Optional for fakes in tests. */
  clearNote?(): void;
  /** Set when an answer was to be read aloud and no voice works in this view. Optional for fakes. */
  voiceNote?: string;
  /**
   * The main microphone control. Off: open the microphone, for a conversation (hands-free) or one thing.
   * Talk: send what was said. Chat or wake: end it. Call straight from a press.
   */
  toggle(): void;
  /** Start or stop listening for "Hey Claude". Call straight from a press. */
  toggleWake(): void;
  /** End whatever listening is going on; words half heard go into the box. */
  endListening(): void;
  /**
   * Say an answer, sentence by sentence as it streams: call with the text so far and `done: false`, then
   * with the whole answer and `done: true`. `id` tells answers apart (a new id starts a new answer).
   */
  speak(text: string, opts?: { done?: boolean; id?: number }): void;
  /** Stop speaking and drop what is queued; the rest of this answer is not spoken. */
  hush(): void;
  /** Call inside a press (Send): lets the device's voice and the sounds start later. */
  unlock(): void;
}

export interface VoiceOptions {
  /** Something the player said, ready to be answered. */
  onUtterance(text: string, from: HeardFrom): void;
  /** Words heard when listening was cut off: keep them where the player can see them. */
  onLeftover(text: string): void;
  /** "Stop" (or wait, cancel, never mind): stop the answer and the speech, ask nothing. */
  onStop?(): void;
}

/** One answer's speech: how far it got, and whether it was hushed. */
interface Saying {
  id: number;
  progress: SpeechProgress;
  done: boolean;
  hushed: boolean;
}

let oneShot = -1;

export function useVoice({ onUtterance, onLeftover, onStop }: VoiceOptions): Voice {
  const hub = useDictationHub();
  const tts = useTtsHub();
  const { voice: device, state: deviceState } = useBrowserVoice();
  const [mode, setModeState] = useState<MicMode>('off');
  const [live, setLive] = useState(false);
  const [awake, setAwake] = useState(false);
  const [heard, setHeard] = useState('');
  const [hostSpeaking, setHostSpeaking] = useState(false);
  const [speakOn, setSpeakOnState] = useState(() => readPref(SPEAK_KEY) !== 'off');
  const [voiceName, setVoiceName] = useState<VoiceName>(() => VOICES.find((v) => v === readPref(NAME_KEY)) ?? VOICES[0]);
  const [handsFreePref, setHandsFreePref] = useState<boolean | null>(() => {
    const v = readPref(HANDS_FREE_KEY);
    return v === 'on' ? true : v === 'off' ? false : null;
  });
  const handsFree = handsFreePref ?? !!device;
  const [sounds, setSoundsState] = useState(() => readPref(SOUNDS_KEY) !== 'off');
  const [rate, setRateState] = useState(readRate);
  const [note, setNote] = useState<string>();
  const flags = useSyncExternalStore(subscribeFailover, failoverState, failoverState);
  const hostOk = !!tts && flags.hostVoice === null;
  const hostOkRef = useRef(hostOk);
  hostOkRef.current = hostOk;
  /** An answer was to be read aloud (so a missing voice is worth saying). */
  const [voiceless, setVoiceless] = useState(false);

  const modeRef = useRef<Mode>('off');
  const buffer = useRef('');
  const awakeRef = useRef(false);
  const silence = useRef<number | undefined>(undefined);
  const drowse = useRef<number | undefined>(undefined);
  const handlers = useRef<VoiceOptions>({ onUtterance, onLeftover, onStop });
  handlers.current = { onUtterance, onLeftover, onStop };
  /** Counts the microphone sessions this hook opened. */
  const gen = useRef(0);
  /** The session opened last has reported that it listens. */
  const listened = useRef(true);
  /** An earlier session was told to stop and its 'idle' has not come yet. */
  const idleOwed = useRef(false);

  /** The device voice is speaking, and until when after it stopped its echo may still come back. */
  const deviceSpeaking = useRef(false);
  const echoUntil = useRef(0);
  /** "Hey Claude" was heard over the voice: the next words count, echo window or not. */
  const bypass = useRef(false);
  const saying = useRef<Saying>({ id: oneShot, progress: SPEECH_START, done: true, hushed: false });
  const hostQueue = useRef<string[]>([]);
  const hostGen = useRef(0);
  const pumping = useRef(-1);
  const prefs = useRef({ speakOn, voiceName, sounds, handsFree, rate });
  prefs.current = { speakOn, voiceName, sounds, handsFree, rate };
  const deviceWorks = useRef(deviceState.works);
  deviceWorks.current = deviceState.works;

  const setMode = useCallback((next: Mode) => {
    modeRef.current = next;
    setModeState(next === 'closing' ? 'off' : next);
  }, []);

  const clearTimers = useCallback(() => {
    window.clearTimeout(silence.current);
    window.clearTimeout(drowse.current);
  }, []);

  const takeBuffer = useCallback((): string => {
    const text = buffer.current.trim();
    buffer.current = '';
    setHeard('');
    return text;
  }, []);

  const sleep = useCallback(() => {
    awakeRef.current = false;
    setAwake(false);
  }, []);

  const cue = useCallback((kind: 'taken' | 'ready') => {
    if (prefs.current.sounds) getCues().play(kind);
  }, []);

  /** What is heard now is the device voice's own echo. */
  const echoing = useCallback(() => !bypass.current && (deviceSpeaking.current || Date.now() < echoUntil.current), []);

  /** Which voice says the next piece of an answer, if any. */
  const engine = useCallback((): 'host' | 'device' | null => {
    if (!prefs.current.speakOn) return null;
    const m = modeRef.current;
    const deviceOk = !!device && deviceWorks.current !== false;
    if (m === 'chat' || m === 'wake') return deviceOk ? 'device' : null;
    if (m === 'off') return tts && hostOkRef.current ? 'host' : deviceOk ? 'device' : null;
    return null;
  }, [device, tts]);

  const pumpHost = useCallback(async () => {
    if (!tts || pumping.current === hostGen.current) return;
    const g = hostGen.current;
    pumping.current = g;
    try {
      while (hostQueue.current.length && hostGen.current === g) {
        const piece = hostQueue.current.shift()!;
        // Resolves when the piece is spoken: the next one follows it. It must show it started, though.
        const w = watchStart({
          begin: () => tts.speak(piece, { voice: prefs.current.voiceName, rate: prefs.current.rate }),
          listen: (sign) => tts.subscribe((state) => state === 'speaking' && sign(true)),
          resolvedIsSign: true,
          timeoutMs: TTS_START_MS,
        });
        const first = await w.outcome;
        if (first.kind !== 'started') {
          // Claude's voice does not work in this view: this piece and the rest go to the device's voice.
          killHostVoice(first.kind === 'silent' ? 'silent' : first.message);
          try {
            tts.stop();
          } catch {
            /* it was not speaking */
          }
          if (hostGen.current !== g) break;
          const rest = [piece, ...hostQueue.current];
          hostQueue.current = [];
          if (device && deviceWorks.current !== false) for (const p of rest) device.speak(p, { rate: prefs.current.rate });
          break;
        }
        try {
          await w.done;
        } catch {
          if (hostGen.current === g) hostQueue.current = [];
          break;
        }
      }
    } finally {
      if (pumping.current === g) pumping.current = -1;
    }
  }, [tts]);

  const hush = useCallback(() => {
    saying.current.hushed = true;
    hostGen.current++;
    hostQueue.current = [];
    tts?.stop();
    device?.cancel();
  }, [device, tts]);

  const speak = useCallback(
    (text: string, opts: { done?: boolean; id?: number } = {}) => {
      const done = opts.done ?? true;
      const id = opts.id ?? --oneShot;
      let say = saying.current;
      if (say.id !== id) {
        say = { id, progress: SPEECH_START, done: false, hushed: false };
        saying.current = say;
      }
      if (say.done || say.hushed) return;
      const r = nextSpeech(say.progress, text, done);
      say.progress = r.progress;
      say.done = done;
      const e = engine();
      if (e === 'host') {
        hostQueue.current.push(...r.pieces);
        if (r.pieces.length) void pumpHost();
      } else if (e === 'device') {
        for (const piece of r.pieces) device!.speak(piece, { rate: prefs.current.rate });
      }
      // Something was to be read aloud: if no voice turns out to work, that is said once, under the talk.
      if (r.pieces.length && e !== null) setVoiceless(true);
      else if (r.pieces.length && prefs.current.speakOn && modeRef.current === 'off') setVoiceless(true);
      // A conversation listens again: at once when the answer is shown, not spoken; when the voice stops otherwise.
      if (done && modeRef.current === 'chat' && !(e === 'device' && (r.pieces.length > 0 || deviceSpeaking.current))) cue('ready');
    },
    [cue, device, engine, pumpHost],
  );

  // The device voice starts and stops: what the microphone hears meanwhile is its echo.
  useEffect(() => {
    const now = deviceState.speaking;
    if (now === deviceSpeaking.current) return;
    deviceSpeaking.current = now;
    window.clearTimeout(silence.current);
    if (now) {
      bypass.current = false;
    } else {
      echoUntil.current = Date.now() + ECHO_TAIL_MS;
      const s = saying.current;
      if (s.done && !s.hushed && modeRef.current === 'chat') cue('ready');
    }
    // Nothing heard over the voice leaks into the next thing said.
    const m = modeRef.current;
    if (m === 'chat' || m === 'wake') {
      buffer.current = '';
      setHeard('');
    }
  }, [cue, deviceState.speaking]);

  // The voice turned out not to work while an answer waited for it: listening again, shown not spoken.
  useEffect(() => {
    const s = saying.current;
    if (deviceState.works === false && s.done && !s.hushed && modeRef.current === 'chat') cue('ready');
  }, [cue, deviceState.works]);

  /**
   * Tell the microphone to stop and wait until it has, or CLOSE_MS at most: a stop that never
   * answers must not keep the microphone closing for ever.
   */
  const stopHub = useCallback(async () => {
    if (!hub) return;
    idleOwed.current = true;
    let timer: number | undefined;
    await Promise.race([
      hub.stop().catch(() => undefined),
      new Promise<void>((resolve) => {
        timer = window.setTimeout(resolve, CLOSE_MS);
      }),
    ]);
    window.clearTimeout(timer);
  }, [hub]);

  /** Talk mode is done: close the microphone, wait for the last words, send them. */
  const endTalk = useCallback(async () => {
    clearTimers();
    if (modeRef.current !== 'talk') return;
    const g = gen.current;
    setMode('closing');
    // Words still arriving while it closes are kept (onFinal in 'closing').
    await stopHub();
    if (gen.current !== g || (modeRef.current as Mode) !== 'closing') return;
    setMode('off');
    const text = takeBuffer();
    if (text) handlers.current.onUtterance(text, 'talk');
  }, [clearTimers, setMode, stopHub, takeBuffer]);

  /** Close the microphone and drop what was half heard. */
  const stopAll = useCallback(() => {
    clearTimers();
    sleep();
    takeBuffer();
    bypass.current = false;
    const g = gen.current;
    setMode('closing');
    void stopHub().then(() => {
      if (gen.current === g && modeRef.current === 'closing') setMode('off');
    });
  }, [clearTimers, setMode, sleep, stopHub, takeBuffer]);

  /** End a conversation or "Hey Claude" by a press: words half heard go into the box, not to Claude. */
  const endOpen = useCallback(() => {
    const left = buffer.current.trim();
    stopAll();
    if (left) handlers.current.onLeftover(left);
  }, [stopAll]);

  /** Something complete was said in a conversation or after "Hey Claude": end, stop, or send it. */
  const take = useCallback(
    (said: string, from: 'chat' | 'wake') => {
      if (!said) return;
      bypass.current = false;
      if (isGoodbye(said)) {
        stopAll();
        return;
      }
      if (isStopCommand(said)) {
        hush();
        handlers.current.onStop?.();
        return;
      }
      cue('taken');
      handlers.current.onUtterance(said, from);
    },
    [cue, hush, stopAll],
  );

  /** Chat mode: a pause after the last words. */
  const finishChat = useCallback(() => {
    if (modeRef.current !== 'chat') return;
    take(takeBuffer(), 'chat');
  }, [take, takeBuffer]);

  /** Wake mode: the command is complete. */
  const finishWake = useCallback(() => {
    sleep();
    take(takeBuffer(), 'wake');
  }, [sleep, take, takeBuffer]);

  /** The wake timers after something was heard: send after a pause, or doze off when only the phrase came. */
  const armWake = useCallback(() => {
    clearTimers();
    if (buffer.current) silence.current = window.setTimeout(finishWake, SILENCE_MS);
    else drowse.current = window.setTimeout(sleep, AWAKE_MS);
  }, [clearTimers, finishWake, sleep]);

  /** A phrase heard over the device voice: almost always its echo. */
  const overVoice = useCallback(
    (text: string) => {
      const d = echoDecision(text);
      if (d.kind === 'drop') return;
      hush();
      if (d.kind === 'stop') {
        handlers.current.onStop?.();
        return;
      }
      bypass.current = true;
      buffer.current = '';
      setHeard('');
      if (d.kind === 'send') {
        if (modeRef.current === 'wake') sleep();
        take(d.text, modeRef.current === 'wake' ? 'wake' : 'chat');
      } else if (modeRef.current === 'wake') {
        awakeRef.current = true;
        setAwake(true);
        armWake();
      }
    },
    [armWake, hush, sleep, take],
  );

  useEffect(() => {
    if (!hub) return;
    return hub.subscribe({
      onPartial(text) {
        const m = modeRef.current;
        if (m === 'talk') {
          setHeard(joinHeard(buffer.current, text));
          // Still talking: the pause that sends it starts again from these words.
          if (text) {
            window.clearTimeout(silence.current);
            silence.current = window.setTimeout(() => void endTalk(), SILENCE_MS);
          }
        } else if (m === 'chat') {
          if (echoing()) return;
          setHeard(joinHeard(buffer.current, text));
          if (text) {
            window.clearTimeout(silence.current);
            silence.current = window.setTimeout(finishChat, CHAT_SILENCE_MS);
          }
        } else if (m === 'wake') {
          if (echoing()) return;
          if (awakeRef.current) {
            setHeard(joinHeard(buffer.current, text));
            if (text) armWake();
          } else if (afterWake(text) !== null) {
            // Not settled yet, but the circle can already turn towards the voice.
            setAwake(true);
          }
        }
      },
      onFinal(text) {
        const m = modeRef.current;
        if (m === 'talk' || m === 'closing') {
          buffer.current = joinHeard(buffer.current, text);
          setHeard(buffer.current);
          if (m === 'talk') {
            window.clearTimeout(silence.current);
            silence.current = window.setTimeout(() => void endTalk(), SILENCE_MS);
          }
          return;
        }
        if ((m === 'chat' || m === 'wake') && echoing()) {
          overVoice(text);
          return;
        }
        if (m === 'chat') {
          buffer.current = joinHeard(buffer.current, text);
          setHeard(buffer.current);
          window.clearTimeout(silence.current);
          silence.current = window.setTimeout(finishChat, CHAT_SILENCE_MS);
          return;
        }
        if (m !== 'wake') return;
        const command = afterWake(text);
        if (!awakeRef.current) {
          if (command === null) {
            setAwake(false);
            return;
          }
          awakeRef.current = true;
          setAwake(true);
          buffer.current = command;
        } else {
          // Saying the phrase again starts the command over.
          buffer.current = command !== null ? command : joinHeard(buffer.current, text);
        }
        setHeard(buffer.current);
        // The phrase alone: wait a little for the command, then doze off again.
        armWake();
      },
      onState(state, reason) {
        if (state === 'listening') {
          listened.current = true;
          idleOwed.current = false;
          // It did start after all, only late: the next press may use it again.
          if (micDead() === 'silent') reviveMic();
        }
        if (state !== 'idle') {
          setLive(state === 'listening');
          return;
        }
        // The 'idle' of a session stopped earlier, arriving after a new one was opened: not ours.
        if (idleOwed.current && !listened.current) {
          idleOwed.current = false;
          return;
        }
        idleOwed.current = false;
        setLive(false);
        const m = modeRef.current;
        if (m === 'closing') return;
        clearTimers();
        const text = takeBuffer();
        if (m === 'talk' && text && (reason === 'viewer_stopped' || reason === 'stopped')) handlers.current.onUtterance(text, 'talk');
        else if (text) handlers.current.onLeftover(text);
        sleep();
        setMode('off');
        // A microphone refused for the page (the browser's recognition says so after it started): the
        // fail-over note, since the next tap is keyboard talk.
        if (reason && END_NOTE[reason]) setNote(DEAD_MIC_REASONS.has(reason) && micDead() ? MIC_FAILOVER_NOTE : END_NOTE[reason]);
      },
    });
  }, [armWake, clearTimers, echoing, endTalk, finishChat, hub, overVoice, setMode, sleep, takeBuffer]);

  useEffect(() => {
    if (!tts) return;
    return tts.subscribe((state) => setHostSpeaking(state === 'speaking'));
  }, [tts]);

  // Leaving the page: the timers go with it. The platform closes the microphone itself.
  useEffect(() => clearTimers, [clearTimers]);

  const unlock = useCallback(() => {
    device?.unlock();
    getCues().unlock();
  }, [device]);

  const open = useCallback(
    (next: 'talk' | 'chat' | 'wake') => {
      if (!hub) return;
      hush();
      buffer.current = '';
      setHeard('');
      sleep();
      bypass.current = false;
      setMode(next);
      gen.current += 1;
      const g = gen.current;
      listened.current = false;
      // Straight from the press, with nothing awaited before it: the platform requires that. Watched: a
      // start that throws, or shows no sign of listening in time, gives the microphone up for this page.
      const w = watchStart({
        begin: () => hub.start(),
        listen: (sign) =>
          hub.subscribe({
            onPartial: () => sign(true),
            onFinal: () => sign(true),
            onState: (state, reason) => {
              if (state !== 'idle') sign(true);
              else if (reason && DEAD_MIC_REASONS.has(reason)) sign({ failed: reason });
            },
          }),
        timeoutMs: MIC_START_MS,
      });
      unlock();
      void w.outcome.then((o) => {
        if (o.kind === 'started') return;
        if (o.kind === 'threw' && o.code && PASSING_MIC_CODES.has(o.code)) {
          if (gen.current === g && modeRef.current === next) setMode('off');
          if (END_NOTE[o.code]) setNote(END_NOTE[o.code]);
          return;
        }
        killMic(o.kind === 'silent' ? 'silent' : o.message);
        if (gen.current !== g) return;
        clearTimers();
        takeBuffer();
        setMode('closing');
        void stopHub().then(() => {
          if (gen.current === g && modeRef.current === 'closing') setMode('off');
        });
        setNote(MIC_FAILOVER_NOTE);
      });
    },
    [clearTimers, hub, hush, setMode, sleep, stopHub, takeBuffer, unlock],
  );

  /** Switch what counts while the microphone stays open; words heard so far go where the player can see them. */
  const switchOpen = useCallback(
    (next: 'chat' | 'wake') => {
      clearTimers();
      const sofar = takeBuffer();
      sleep();
      setMode(next);
      if (sofar) handlers.current.onLeftover(sofar);
    },
    [clearTimers, setMode, sleep, takeBuffer],
  );

  const toggle = useCallback(() => {
    setNote(undefined);
    const m = modeRef.current;
    if (m === 'talk') void endTalk();
    else if (m === 'chat' || m === 'wake') endOpen();
    else if (m === 'off') open(prefs.current.handsFree ? 'chat' : 'talk');
  }, [endOpen, endTalk, open]);

  const toggleWake = useCallback(() => {
    setNote(undefined);
    const m = modeRef.current;
    if (m === 'wake') stopAll();
    else if (m === 'talk' || m === 'chat') switchOpen('wake');
    else if (m === 'off') open('wake');
  }, [open, stopAll, switchOpen]);

  const endListening = useCallback(() => {
    const m = modeRef.current;
    if (m === 'talk') void endTalk();
    else if (m === 'chat' || m === 'wake') endOpen();
  }, [endOpen, endTalk]);

  const setSpeakOn = useCallback(
    (on: boolean) => {
      setSpeakOnState(on);
      writePref(SPEAK_KEY, on ? 'on' : 'off');
      if (!on) hush();
    },
    [hush],
  );

  const nextVoice = useCallback(() => {
    setVoiceName((cur) => {
      const next = VOICES[(VOICES.indexOf(cur) + 1) % VOICES.length]!;
      writePref(NAME_KEY, next);
      return next;
    });
  }, []);

  const setHandsFree = useCallback((on: boolean) => {
    setHandsFreePref(on);
    writePref(HANDS_FREE_KEY, on ? 'on' : 'off');
  }, []);

  const setSounds = useCallback((on: boolean) => {
    setSoundsState(on);
    writePref(SOUNDS_KEY, on ? 'on' : 'off');
  }, []);

  const setRate = useCallback(
    (next: number) => {
      const r = clampRate(next);
      setRateState(r);
      prefs.current.rate = r;
      writePref(RATE_KEY, String(r));
      // What Claude's voice is reading now speeds up at once; the device voice takes it from the next sentence.
      tts?.setRate(r);
    },
    [tts],
  );

  const setDeviceVoice = useCallback((id: string) => device?.setVoice(id), [device]);

  const clearNote = useCallback(() => setNote(undefined), []);

  const deviceOk = !!device && deviceState.works !== false;
  const answersSpoken =
    speakOn && (mode === 'chat' || mode === 'wake' ? deviceOk : mode === 'off' ? hostOk || deviceOk : false);
  const voiceNote = voiceless && speakOn && !hostOk && !deviceOk ? NO_VOICE_NOTE : undefined;

  return {
    canListen: !!hub && flags.mic === null,
    canSpeak: hostOk || !!device,
    hostVoice: hostOk,
    mode,
    live,
    awake,
    heard,
    speaking: hostSpeaking || deviceState.speaking,
    speakOn,
    setSpeakOn,
    voiceName,
    nextVoice,
    handsFree,
    setHandsFree,
    device: { available: !!device, works: deviceState.works, voices: deviceState.voices, voiceId: deviceState.voiceId, setVoice: setDeviceVoice },
    rate,
    setRate,
    sounds,
    setSounds,
    answersSpoken,
    note,
    clearNote,
    voiceNote,
    toggle,
    toggleWake,
    endListening,
    speak,
    hush,
    unlock,
  };
}
