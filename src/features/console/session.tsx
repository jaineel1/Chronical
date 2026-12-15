import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { applyHealthLine } from '@/features/health/apply';
import { applyPushLine } from '@/features/work/pushLine';
import { filePushJots } from '@/features/work/pushJots';
import { useLocation, useNavigate } from 'react-router';
import { useProfile, useTable } from '@/data/hooks';
import { getInboxHandler, setInboxHandler, type InboxHandler } from '@/data/hostInbox';
import { useHostSaveState } from '@/data/hostSaveState';
import { noteRepo } from '@/data/repo';
import type { Note, Pillar } from '@/data/types';
import { gatherNightlyInput } from '@/features/campfire/gather';
import { useIsDesktop, useNow } from '@/features/campfire/parts';
import { useTalkNote } from '@/features/talk/queries';
import { describeHostFailure, isHosted, type SampleEffort, type Sampler } from '@/lib/claude/host';
import { useSamplerStatus } from '@/lib/claude/useHost';
import { forSpeech } from '@/lib/claude/voice';
import { DEFAULT_ROLLOVER_HOUR, todayKey } from '@/lib/dates';
import { buildConsoleContext, buildConsoleMessages, type ConsolePlace } from '@/lib/prompt/console';
import {
  TALK_NOTE_TITLE,
  alternating,
  appendTalk,
  carriedJotsTurn,
  clearTalkText,
  jotLastLine,
  PACE_OF_MODE,
  paceFor,
  paceOptions,
  parseTalk,
  parseTalkAll,
  photoOnlyLine,
  unfiledJots,
  type EffortMode,
  type Pace,
  type TalkTurn,
} from '@/lib/prompt/talk';
import { applyChange, voiceTools, type Kept, type PendingChange, type VoiceHost } from './commands';
import { endsSentence, watchFirstRound } from './earlyFinish';
import { freshStart } from './fresh';
import { runNight } from './night';
import { partSpaceFor } from './parts';
import type { OrbMood } from './orbState';
import { UNREADABLE_PHOTO, browserCodec, looksLikeImage, newPhotoId, preparePhoto, saveThumb, type PhotoCodec, type PreparedPhoto } from './photos';
import { restorePending, savePending } from './pendingStore';
import { readCarriedJots, readConsoleExtras, useCarriedJots } from './queries';
import { VoiceSessionContext, type AskOptions, type KeptItem, type PhotoCapability, type VoiceSession } from './sessionContext';
import { readNeedsSetup } from './setup';
import { cleanInboxText, inboxFromLabel, readInboxFrom, rememberInboxFrom } from './ui/inboxFrom';
import { useVoice, type Voice } from './useVoice';
import { conversationOnScreen } from './VoiceDockRules';
import { joinHeard, jotFromSpeech } from './wake';

/** Where the old two-way choice (low or high) was kept. Read once, to carry a 'high' over. */
const EFFORT_KEY = 'chronicle.voice.effort';
const EFFORT_MODE_KEY = 'chronicle.voice.effortMode';

export const HELD_NOTICE = "Sending this when tonight's letter is in.";
export const LETTER_STOPPED_NOTICE = "Stopped tonight's letter. The day stays closed; ask for tonight's log again to get the letter.";
export const EMPTY_NOTICE = 'Claude sent back nothing that time. What you said is in the talk; say it again or add to it.';
export const OFFLINE_ERROR = 'Claude is not on this page right now, so there is no one to answer. Your words are back in the box.';
export const LETTER_STOPPED_HELD_NOTICE = "Stopped tonight's letter. What you said meanwhile was not sent: it is back in the box. Ask for tonight's log again to get the letter.";
export const NIGHT_CUT_NOTICE =
  "Tonight's log was not sent: the answer that was to send it was cut before it finished. Say \"send tonight's log\" when you want the letter.";
export const CONNECTING_NOTICE = 'Claude is still connecting to this page. What you said goes as soon as it is here.';
export { JOT_NOTICE } from './talkText';
/** What "Think deeper" sends, at the deep pace. */
export const THINK_DEEPER_LINE = 'Think that through properly.';
/** What "File now" sends. */
export const FILE_JOTS_LINE = 'File what I jotted.';

/** Failures that mean the plan's usage is spent for now: the line can be kept as a jot instead. */
const LIMIT_CODES = new Set(['rate_limited', 'sampling_disabled']);

/** More photos were given than one line can carry. */
export function tooManyPhotosNotice(max: number): string {
  return max === 1 ? 'One photo goes with a line, so the first one is attached.' : `${max} photos go with a line, so the first ${max} are attached.`;
}

/** A photo bigger than the host takes, even after it was made smaller here. */
export const PHOTO_TOO_BIG = 'That photo is too large to send even after shrinking it, so it was not added.';

const NO_PHOTOS: PhotoCapability = { can: false, max: 0, accept: '' };

/** Photos on their way with one line. `thumb` is '' when the line was asked without one. */
type Outgoing = { id: string; blob: Blob; thumb: string }[];

/** The player's line could not be written into today's talk, so it was not sent either. */
export function lineNotSavedError(e: unknown): string {
  const why = e instanceof Error && e.message ? ` (${e.message})` : '';
  return `Your words could not be saved${why}, so they were not sent. They are back in the box: send them again.`;
}

function readEffortMode(): EffortMode {
  try {
    const mode = localStorage.getItem(EFFORT_MODE_KEY);
    if (mode === 'auto' || mode === 'low' || mode === 'medium' || mode === 'high') return mode;
    return localStorage.getItem(EFFORT_KEY) === 'high' ? 'high' : 'auto';
  } catch {
    return 'auto';
  }
}

const EFFORT_OF_PACE: Record<Pace, SampleEffort> = { quick: 'low', steady: 'medium', deep: 'high' };

/**
 * The place a line is said from: the part whose space holds the path, its rules and its note read fresh.
 * A note that fails to read is left out; the place still counts.
 */
export async function readPlace(pathname: string, at: { date: string; now: Date }): Promise<{ place: ConsolePlace; pace?: 'steady' } | undefined> {
  const hit = partSpaceFor(pathname);
  if (!hit) return undefined;
  const { space } = hit;
  const note = space.note ? await space.note(pathname, at).catch(() => undefined) : undefined;
  const place: ConsolePlace = { label: space.label, rules: space.rules, ...(note?.trim() ? { note: note.trim() } : {}) };
  return { place, ...(space.pace === 'steady' ? { pace: 'steady' as const } : {}) };
}

function isTalk(n: Note): boolean {
  return n.text.startsWith(TALK_NOTE_TITLE);
}

/**
 * Add turns to the end of the day's talk note, in one read-modify-write, so nothing written to the
 * note in between (another tab, an edit at the Campfire) is lost. `create: false` for replies: a
 * note the player deleted is not brought back by an answer.
 */
function appendToTalk(date: string, added: TalkTurn[], create: boolean): Promise<Note | undefined> {
  // Claude's turns go in before lines jotted while they were written, so those stay unfiled.
  const beforeJots = added.every((t) => t.who === 'gm');
  return noteRepo.revise(date, 'rant', isTalk, (current) => appendTalk(current, added, { beforeJots }), { create });
}

/** True for controls that use Esc themselves (clearing, closing a picker, leaving a field). */
function takesEsc(target: EventTarget | null): boolean {
  const el = target instanceof HTMLElement ? target : null;
  if (!el) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName !== 'INPUT') return false;
  return !/^(button|submit|reset|checkbox|radio|image|file|color)$/i.test((el as HTMLInputElement).type);
}

/** Marks the conversation's own text box, where Esc stops an answer being written. */
export const COMPOSER_ATTR = 'data-voice-composer';

function isComposer(target: EventTarget | null): boolean {
  const el = target instanceof HTMLElement ? target : null;
  return !!el && (el.hasAttribute(COMPOSER_ATTR) || el.getAttribute('data-testid') === 'voice-text');
}

/** True for keys pressed where typing or pressing already means something. */
function inControl(target: EventTarget | null): boolean {
  const el = target instanceof HTMLElement ? target : null;
  if (!el) return false;
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON|A|LABEL)$/.test(el.tagName) || el.getAttribute('role') === 'button';
}

/** Whether an answer to a line asked now will be said aloud, by Claude's voice or the device's. */
function willSpeak(v: Voice | null | undefined): boolean {
  return !!v && v.answersSpoken;
}

/** Moved to `@/lib/claude/voice`, beside the sentence splitter; kept here for old imports. */
export { forSpeech };

function codeOf(e: unknown): string | undefined {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
}

/** The home screen has no prompt to copy: failures never point at one. */
function failureText(e: unknown): string {
  const opts = { canCopyPrompt: false };
  return e && typeof e === 'object' && 'code' in e ? describeHostFailure(e, opts) : e instanceof Error ? e.message : describeHostFailure(e, opts);
}

/** One answer being written. */
interface Flight {
  seq: number;
  date: string;
  controller: AbortController;
  /** What Claude has written so far. */
  partial: string;
}

/**
 * Holds the voice session for the whole app. Every line the player says or types goes to Claude
 * (Opus by name, the most capable tier where that name cannot run) together with the game as it
 * stands, and with the tools that let Claude file what was said.
 *
 * Like a chat, a new line never waits: it cuts the answer being written (what was written stays in
 * the talk, marked as cut), stops the voice, and is answered with the whole talk so far. The one
 * exception is tonight's letter, which is not thrown away for a line: the line is held and sent when
 * the letter is in.
 */
export function VoiceSessionProvider({ children, photoCodec = browserCodec }: { children: ReactNode; photoCodec?: PhotoCodec }) {
  const profile = useProfile();
  const now = useNow();
  const rollover = profile?.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const date = todayKey(rollover, now);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { boot } = useHostSaveState();
  const { ready, sampler } = useSamplerStatus();
  const note = useTalkNote(date);
  const turns = useMemo(() => (note ? parseTalk(note.text) : []), [note]);
  const carried = useCarriedJots(date);
  /** Claude has answered today: earlier days' unfiled jots were carried into that answer. */
  const answeredToday = useMemo(() => (note ? parseTalkAll(note.text).some((t) => t.who === 'gm') : false), [note]);
  const toFile = unfiledJots(turns).length + (answeredToday ? 0 : (carried ?? []).reduce((n, d) => n + d.lines.length, 0));
  const needsSetup = useTable(readNeedsSetup, []) ?? false;

  const [writing, setWriting] = useState<string | null>(null);
  const [night, setNight] = useState<number | null>(null);
  const [held, setHeldState] = useState<string | null>(null);
  const [kept, setKept] = useState<KeptItem[]>([]);
  const [pending, setPendingState] = useState<PendingChange[]>([]);
  const [focus, setFocus] = useState<{ pillar: Pillar; nonce: number } | null>(null);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [answeredBy, setAnsweredBy] = useState<string>();
  const [repliedAt, setRepliedAt] = useState<number | null>(null);
  const [effortMode, setEffortModeState] = useState<EffortMode>(readEffortMode);
  const [lastPace, setLastPace] = useState<Pace>('steady');
  /** The pace of the last answer that finished, for "Think deeper"; null before any, or after a deep one. */
  const [answerPace, setAnswerPace] = useState<Pace | null>(null);
  const [draft, setDraft] = useState('');
  const [canAct, setCanAct] = useState(true);
  const [photos, setPhotos] = useState<PhotoCapability>(NO_PHOTOS);
  const [attached, setAttachedState] = useState<PreparedPhoto[]>([]);
  /** The last line failed on a usage limit: it can be kept as a jot. */
  const [canJotFailed, setCanJotFailed] = useState(false);
  /** How many photos the answer being written was asked with. */
  const [flightPhotos, setFlightPhotos] = useState(0);
  /** The conversation open in place on the screen he is on (the floating panel, or the sheet on a phone). */
  const [talkOpen, setTalkOpen] = useState(false);
  const [talkOpeners, setTalkOpeners] = useState<readonly string[] | undefined>(undefined);
  const desktop = useIsDesktop();

  /** The answer being written, if any. */
  const flight = useRef<Flight | null>(null);
  /** Counts asks; a callback from an earlier one is ignored. */
  const seq = useRef(0);
  /** Tonight's letter being written, if any. */
  const letter = useRef<AbortController | null>(null);
  /** A line said while the letter is written. */
  const heldRef = useRef<string | null>(null);
  const heldPhotos = useRef<Outgoing>([]);
  /** A line said before the host has said whether Claude is on the page. */
  const waiting = useRef<string | null>(null);
  const waitingPhotos = useRef<Outgoing>([]);
  const attachedRef = useRef<PreparedPhoto[]>([]);
  const maxBytes = useRef(Number.POSITIVE_INFINITY);
  /** Writes to the talk note, one after another, in the order they were asked for. */
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  const turnCount = useRef(0);
  const keptId = useRef(0);
  const maxTools = useRef(Number.POSITIVE_INFINITY);
  const live = useRef({ date, rollover, turns, pending, effortMode, canAct, sampler, ready, pathname, desktop });
  live.current = { date, rollover, turns, pending, effortMode, canAct, sampler, ready, pathname, desktop };

  /**
   * Open the conversation where he is. Home on a wide screen already shows it (the column): nothing
   * changes there, so leaving Home later does not pop a panel he never asked for. No model call, no mic.
   */
  const openTalk = useCallback((opts: { openers?: readonly string[] } = {}) => {
    const { pathname: path, desktop: wide } = live.current;
    if (conversationOnScreen(path, wide)) return;
    setTalkOpeners(opts.openers?.length ? opts.openers.slice(0, 6) : undefined);
    setTalkOpen(true);
  }, []);
  const closeTalk = useCallback(() => {
    setTalkOpen(false);
    setTalkOpeners(undefined);
  }, []);

  /**
   * Today, read off the clock now. The `date` above follows a clock that ticks every 20 seconds and
   * sleeps with the device, so a line said right after waking past the rollover would land on yesterday.
   */
  const freshDate = useCallback(() => todayKey(live.current.rollover, new Date()), []);

  // A new day starts with a clean slate of kept lines. Proposals stay: they wait up to three days for a yes.
  const [day, setDay] = useState(date);
  if (day !== date) {
    setDay(date);
    setKept([]);
  }

  /** The game the stored proposals belong to. */
  const game = useRef<string | undefined>(undefined);
  game.current = profile?.createdAt;

  const setPending = useCallback((next: PendingChange[]) => {
    live.current.pending = next;
    setPendingState(next);
    // Kept over a reload; parsed again when read back.
    savePending(next, game.current);
  }, []);

  // Proposals kept before a reload come back once, when the game is known, parsed against it as it is now.
  const restored = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (restored.current || profile === undefined) return;
    restored.current = true;
    if (!profile) return;
    restorePending(profile.createdAt)
      .then((back) => {
        if (!mounted.current || !back.length) return;
        const cur = live.current.pending;
        const have = new Set(cur.map((p) => p.id));
        setPending([...back.filter((p) => !have.has(p.id)), ...cur]);
      })
      .catch(() => undefined);
  }, [profile, setPending]);

  const setAttached = useCallback((next: PreparedPhoto[]) => {
    attachedRef.current = next;
    setAttachedState(next);
  }, []);

  const setHeld = useCallback((next: string | null) => {
    heldRef.current = next;
    setHeldState(next);
  }, []);

  const queueSave = useCallback(<T,>(write: () => Promise<T>): Promise<T> => {
    const done = saves.current.then(write);
    saves.current = done.catch(() => undefined);
    return done;
  }, []);

  // Can this view run tools at all, and how many? Asking costs nothing and prompts nobody.
  useEffect(() => {
    if (!sampler?.limits) return;
    let on = true;
    sampler
      .limits()
      .then((l) => {
        if (!on) return;
        maxTools.current = l.tools?.maxCount ?? 0;
        setCanAct(maxTools.current > 0);
        const img = l.images;
        const max = img && Number.isFinite(img.maxCount) ? Math.max(0, Math.floor(img.maxCount)) : 0;
        maxBytes.current = img?.maxInputBytes && img.maxInputBytes > 0 ? img.maxInputBytes : Number.POSITIVE_INFINITY;
        setPhotos(
          img && max > 0
            ? { can: true, max, accept: (Array.isArray(img.mediaTypes) && img.mediaTypes.length ? img.mediaTypes : ['image/jpeg', 'image/png']).join(',') }
            : NO_PHOTOS,
        );
      })
      .catch(() => undefined);
    return () => {
      on = false;
    };
  }, [sampler]);

  const voiceRef = useRef<ReturnType<typeof useVoice> | null>(null);

  /** The index in today's talk of the player's last line, for things kept outside an answer. */
  const lastLine = useCallback(() => Math.max(0, live.current.turns.map((t) => t.who).lastIndexOf('you')), []);

  /**
   * Cut the answer being written: abort it, and keep what it had written as a cut turn. Tools that
   * already ran stay applied; one still running may finish, and what it keeps is still recorded.
   */
  const cut = useCallback((): void => {
    const f = flight.current;
    if (!f) return;
    flight.current = null;
    f.controller.abort();
    setWriting(null);
    const text = f.partial.trim();
    if (text) void queueSave(() => appendToTalk(f.date, [{ who: 'gm', text, cut: true }], false)).catch(() => undefined);
  }, [queueSave]);

  // `run` and `writeLetter` call each other (a held line goes when the letter is in); refs break the knot.
  const runRef = useRef<(line: string, keepNotice: boolean, byVoice?: boolean, out?: Outgoing, force?: Pace) => Promise<void>>(async () => undefined);

  const writeLetter = useCallback(
    async (today: string, s: Sampler) => {
      const controller = new AbortController();
      letter.current = controller;
      setNight(0);
      // Kept here, when the letter really starts: a round that asked for it and was cut never gets this far.
      setKept((prev) => [...prev, { shelf: 'log', text: "Tonight's log sent for the letter", id: ++keptId.current, turn: lastLine() }]);
      try {
        const r = await runNight(today, s, { signal: controller.signal, onProgress: (n) => !controller.signal.aborted && setNight(n) });
        if (!controller.signal.aborted) {
          if (r.ok) setNotice(r.message ?? 'Letter saved. See you in the morning.');
          else setError(r.error ?? 'The letter could not be read.');
        }
      } catch (e) {
        // Stopped by the player: stop() has said so already.
        if (!controller.signal.aborted && codeOf(e) !== 'cancelled') setError(failureText(e));
      } finally {
        if (letter.current === controller) letter.current = null;
        setNight(null);
        const line = heldRef.current;
        const out = heldPhotos.current;
        if (line || out.length) {
          setHeld(null);
          heldPhotos.current = [];
          void runRef.current(line ?? '', true, false, out);
        }
      }
    },
    [lastLine, setHeld],
  );

  const run = useCallback(
    async (words: string, keepNotice: boolean, byVoice = false, out: Outgoing = [], force?: Pace) => {
      const s = live.current.sampler;
      if (!s) return;
      const images = out.map((p) => p.blob);
      const ids = out.map((p) => p.id);
      // Photos with no words still make a line Claude can answer.
      const clean = words || (out.length ? photoOnlyLine(out.length) : '');
      if (!clean) return;
      for (const p of out) if (p.thumb) saveThumb(p.id, p.thumb);
      cut();
      voiceRef.current?.hush();
      const today = freshDate();
      const f: Flight = { seq: ++seq.current, date: today, controller: new AbortController(), partial: '' };
      flight.current = f;
      /** Still the latest ask: nothing newer was asked and Stop was not pressed. Checked after every await. */
      const mine = () => seq.current === f.seq;
      /** The page ended the answer itself after one clean round: the streamed text is the reply. */
      let early = false;
      const stale = () => (f.controller.signal.aborted && !early) || !mine();
      const turn = ++turnCount.current;
      const keptHere: string[] = [];
      let nightWanted = false;
      let index = -1;
      /** The round asked for tonight's letter and ends without sending it: the player is told, nothing is sent. */
      const nightDropped = () => {
        if (nightWanted) setNotice(NIGHT_CUT_NOTICE);
      };
      setError(undefined);
      setCanJotFailed(false);
      if (!keepNotice) setNotice(undefined);
      setWriting('');
      setFlightPhotos(out.length);
      let written: Note | undefined;
      const said: TalkTurn = ids.length ? { who: 'you', text: clean, photos: ids } : { who: 'you', text: clean };
      try {
        // Kept before Claude answers: if the answer fails or is cut, the words are still in tonight's log.
        written = await queueSave(() => appendToTalk(today, [said], true));
      } catch (e) {
        // Neither in the talk nor sent: the words go back into the box, before anything typed since.
        if (words) setDraft((d) => joinHeard(words, d));
        if (out.length) setAttached([...out.map((p) => ({ id: p.id, blob: p.blob, thumb: p.thumb })), ...attachedRef.current]);
        if (mine()) {
          if (flight.current === f) flight.current = null;
          setWriting(null);
          setError(lineNotSavedError(e));
        }
        return;
      }
      /** The tier asked for, said as "what answered" when the page ends the answer itself. */
      let by = '';
      /** Saves, shows and speaks the reply; set once the call is made. */
      let finish: ((text: string, answered: string | undefined) => Promise<void>) | undefined;
      try {
        const talk = written ? parseTalk(written.text) : [said];
        index = talk.map((t) => t.who).lastIndexOf('you');
        if (stale()) return;
        // The whole day counts here, cleared or not: a cleared talk is not the day's first line.
        const allToday = written ? parseTalkAll(written.text) : talk;
        // Until Claude has answered today, lines jotted on earlier days and never filed travel in front.
        const carry = allToday.some((t) => t.who === 'gm') ? undefined : carriedJotsTurn(await readCarriedJots(today).catch(() => []));
        if (stale()) return;
        const at = new Date();
        const act = live.current.canAct;
        // The list the prompt numbers: decide reads its numbers against it for the whole answer.
        const shown = live.current.pending;
        const path = live.current.pathname;
        const [input, extras, where] = await Promise.all([
          gatherNightlyInput(today),
          readConsoleExtras(
            today,
            at,
            shown.map((p) => p.summary),
            act,
            // Said aloud only with the microphone closed, so only then is the answer asked to be short.
            { spoken: willSpeak(voiceRef.current) },
          ),
          readPlace(path, { date: today, now: at }).catch(() => undefined),
        ]);
        const jots = unfiledJots(talk).length + (carry ? carry.text.split('\n').filter((l) => l.startsWith('[jotted]')).length : 0);
        const pace: Pace =
          force ??
          paceFor(clean, live.current.effortMode, { byVoice, photos: out.length, jots, setup: extras.setup === true, ...(where?.pace ? { space: where.pace } : {}) });
        const tier = paceOptions(pace, { setup: extras.setup === true });
        setLastPace(pace);
        extras.pace = pace;
        if (where) extras.place = where.place;
        if (stale()) return;
        const host: VoiceHost = {
          date: today,
          questDate: extras.questDate,
          turn,
          now: at,
          navigate: (path) => {
            if (stale()) return;
            // On a phone the conversation is a sheet over the whole screen: it steps aside so he sees what
            // Claude showed. On a wide screen the panel floats beside it and stays.
            if (!live.current.desktop) setTalkOpen(false);
            navigate(path);
          },
          focusPillar: (pillar) => setFocus((cur) => ({ pillar, nonce: (cur?.nonce ?? 0) + 1 })),
          requestNight: () => {
            nightWanted = true;
          },
          getPending: () => live.current.pending,
          setPending,
          promptPending: shown.map((p) => p.id),
          // Recorded even after a cut: what a tool kept is in the game, so it shows under its line.
          keep: (k: Kept) => {
            keptHere.push(k.text);
            setKept((prev) => [...prev, { ...k, id: ++keptId.current, turn: index }]);
          },
        };
        const all = act ? voiceTools(host).slice(0, maxTools.current) : [];
        // One round for something to log: when the first round comes back clean and the reply has streamed
        // to the end of a sentence, the answer ends there (earlyFinish.ts). Never at the deep pace.
        const round =
          pace !== 'deep' && all.length
            ? watchFirstRound(all, (ok) => {
                if (!ok || stale() || nightWanted || !endsSentence(f.partial)) return;
                early = true;
                f.controller.abort();
              })
            : undefined;
        const tools = round ? round.tools : all;
        by = tier.model ?? `the ${tier.modelTier} tier`;
        /** The reply is in: saved, shown, spoken, and tonight's letter written when it was asked for. */
        finish = async (text: string, answered: string | undefined) => {
          flight.current = null;
          const reply = text.trim();
          await queueSave(() => appendToTalk(today, [{ who: 'gm', text: reply }], false));
          // A line asked (or Stop pressed) while the reply was saved has taken over: this one is not spoken.
          if (!mine()) {
            nightDropped();
            return;
          }
          setAnsweredBy(answered);
          setAnswerPace(pace === 'deep' ? null : pace);
          setWriting(null);
          setRepliedAt(Date.now());
          voiceRef.current?.speak(text, { done: true, id: f.seq });
          if (nightWanted) await writeLetter(today, s);
        };
        // This line's photos travel with this call; earlier ones are only named ("with a photo").
        const sent = alternating(talk, { current: index });
        const result = await s(buildConsoleMessages(buildConsoleContext(input, extras), carry ? [carry, ...sent] : sent), {
          ...tier,
          signal: f.controller.signal,
          onText: (p) => {
            if (stale()) return;
            f.partial = p.text;
            setWriting(p.text);
            // Spoken sentence by sentence as it streams, not after the whole answer.
            voiceRef.current?.speak(p.text, { done: false, id: f.seq });
          },
          // A call with tools is never cached; a plain one must not replay an old answer either.
          ...(tools.length ? { tools } : { cache: false }),
          ...(images.length ? { images } : {}),
        });
        if (stale()) {
          nightDropped();
          return;
        }
        await finish(result.text, result.modelApplied ?? (result.modelTierApplied ? `the ${result.modelTierApplied} tier` : by));
      } catch (e) {
        // Ended by the page after one clean round: what streamed is the whole reply, not a cut.
        if (early && finish && mine() && flight.current === f) {
          await finish(f.partial, by).catch((err: unknown) => {
            setWriting(null);
            setError(failureText(err));
          });
          return;
        }
        // Our own abort, or a newer line has taken over: nothing of this ask is shown, except that a
        // letter it had asked for is not coming.
        if (stale()) {
          nightDropped();
          return;
        }
        if (flight.current === f) flight.current = null;
        setWriting(null);
        const code = codeOf(e);
        if (code === 'empty_completion') {
          if (keptHere.length) {
            // The tools did the work and Claude said nothing: say what was filed instead.
            const reply = `Filed: ${keptHere.join('; ')}.`;
            await queueSave(() => appendToTalk(today, [{ who: 'gm', text: reply }], false)).catch(() => undefined);
            if (!mine()) {
              nightDropped();
              return;
            }
            setRepliedAt(Date.now());
            if (nightWanted) await writeLetter(today, s);
          } else {
            setNotice(EMPTY_NOTICE);
          }
          return;
        }
        const partial = (e as { text?: unknown } | null)?.text;
        const sofar = typeof partial === 'string' && partial.trim() ? partial.trim() : f.partial.trim();
        // What Claude had written may stay, unless Claude withdrew it.
        if (sofar && code !== 'refused') {
          await queueSave(() => appendToTalk(today, [{ who: 'gm', text: sofar }], false)).catch(() => undefined);
        }
        nightDropped();
        if (!mine()) return;
        if (code === 'images_unavailable') {
          setPhotos(NO_PHOTOS);
          setError(failureText(e));
        } else if (code === 'tools_unavailable') {
          maxTools.current = 0;
          setCanAct(false);
          setError('This view cannot run commands, so nothing was filed. Say it again to talk it through, or log it at the Campfire.');
        } else if (code !== 'cancelled') {
          setError(failureText(e));
          // Spent for now: what was said can wait as a jot, so nothing typed is lost.
          if (code && LIMIT_CODES.has(code) && !ids.length) setCanJotFailed(true);
        }
      }
    },
    [cut, freshDate, navigate, queueSave, setPending, writeLetter],
  );
  runRef.current = run;

  /** A line from the player, typed or said. Never refused, never left waiting behind an answer. */
  const ask = useCallback(
    (line: string, opts: AskOptions = {}) => {
      const clean = line.trim();
      const blobs = (opts.images ?? []).filter((b) => b instanceof Blob);
      const pool = attachedRef.current;
      const out: Outgoing = blobs.map((blob, i) => {
        const given = opts.photoIds?.[i];
        const id = given && /^[A-Za-z0-9_-]{1,40}$/.test(given) ? given : newPhotoId();
        return { id, blob, thumb: pool.find((p) => p.id === id)?.thumb ?? '' };
      });
      if (!clean && !out.length) return;
      // The photos have left the composer: they belong to this line now.
      if (out.length && pool.some((p) => out.some((o) => o.id === p.id))) setAttached(pool.filter((p) => !out.some((o) => o.id === p.id)));
      if (!live.current.sampler && !live.current.ready) {
        // The host has not said yet whether Claude is on the page: hold the line until it has.
        waiting.current = joinHeard(waiting.current ?? '', clean);
        waitingPhotos.current = [...waitingPhotos.current, ...out];
        setNotice(CONNECTING_NOTICE);
        return;
      }
      if (!live.current.sampler) {
        // No one to answer: the words and photos go back where the player can send them later.
        if (clean) setDraft((d) => joinHeard(d, clean));
        if (out.length) setAttached([...attachedRef.current, ...out]);
        setError(OFFLINE_ERROR);
        return;
      }
      if (letter.current) {
        setHeld(joinHeard(heldRef.current ?? '', clean || photoOnlyLine(out.length)));
        heldPhotos.current = [...heldPhotos.current, ...out];
        setNotice(HELD_NOTICE);
        return;
      }
      void run(clean, false, opts.byVoice === true, out, opts.pace);
    },
    [run, setAttached, setHeld],
  );

  /**
   * `ask` as screens get it: the conversation opens where he is, so he sees the answer. Lines the
   * microphone hears use the inner `ask`: the dock's pill shows them, as before.
   */
  const askHere = useCallback(
    (line: string, opts?: AskOptions) => {
      openTalk();
      ask(line, opts);
    },
    [openTalk, ask],
  );

  /**
   * Jot: keep a line in today's talk without asking Claude. No model is called; Claude files it the next
   * time they really talk. Works with Claude off the page too. Photos do not go with a jot.
   */
  const jot = useCallback(
    async (line: string): Promise<boolean> => {
      const clean = line.trim();
      if (!clean) return false;
      setError(undefined);
      try {
        await queueSave(() => appendToTalk(freshDate(), [{ who: 'you', text: clean, jot: true }], true));
        return true;
      } catch (e) {
        setDraft((d) => joinHeard(clean, d));
        setError(lineNotSavedError(e));
        return false;
      }
    },
    [freshDate, queueSave],
  );

  // Lines from the inbox (Siri, another chat): where today's came from, shown beside "Jotted".
  const [jotFrom, setJotFrom] = useState<Record<string, string>>(() => readInboxFrom(date));
  const [fromDay, setFromDay] = useState(date);
  if (fromDay !== date) {
    setFromDay(date);
    setJotFrom(readInboxFrom(date));
  }

  /**
   * Inbox lines are taken only into a real game: not before the onboarding, and not into the demo (it is
   * thrown away). Until then they wait in the inbox; registering the handler hands them over.
   */
  const takesInbox = !!profile?.onboardedAt && profile.settings.demo !== true;
  useEffect(() => {
    if (!takesInbox) return;
    // Push lines an older build kept as jots are filed and taken out of the talk before anything is said.
    void queueSave(() => filePushJots(freshDate())).catch(() => undefined);
    const handler: InboxHandler = async (item) => {
      // Untrusted plain text: cleaned, then kept exactly like a typed jot (the same escaping), with no call.
      const clean = cleanInboxText(item?.text);
      if (!clean) return;
      // A line from the Health shortcut is filed as numbers, with no call and no jot.
      if (await queueSave(() => applyHealthLine(clean, { today: freshDate() }))) return;
      // A day of commits pushed to a repository is filed on its project, with no call and no jot.
      if (await queueSave(() => applyPushLine(clean, { today: freshDate() }))) return;
      const today = freshDate();
      await queueSave(() => appendToTalk(today, [{ who: 'you', text: clean, jot: true }], true));
      const next = rememberInboxFrom(today, clean, inboxFromLabel(item.from));
      if (mounted.current && today === live.current.date) setJotFrom(next);
    };
    setInboxHandler(handler);
    return () => {
      if (getInboxHandler() === handler) setInboxHandler(null);
    };
  }, [takesInbox, freshDate, queueSave]);

  /** The line that failed on a usage limit becomes a jot. */
  const keepAsJot = useCallback(async () => {
    setCanJotFailed(false);
    setError(undefined);
    try {
      await queueSave(() => noteRepo.revise(freshDate(), 'rant', isTalk, (current) => jotLastLine(current) ?? '', { create: false }));
    } catch (e) {
      setError(lineNotSavedError(e));
    }
  }, [freshDate, queueSave]);

  const attach = useCallback(
    async (files: readonly Blob[] | FileList) => {
      const max = photos.can ? photos.max : 0;
      if (!max) return;
      const list = Array.from(files as ArrayLike<Blob>).filter((f) => looksLikeImage(f as Blob & { name?: string }));
      if (!list.length) return;
      const room = Math.max(0, max - attachedRef.current.length);
      const taken = list.slice(0, room);
      setError(undefined);
      if (list.length > room) setNotice(tooManyPhotosNotice(max));
      for (const file of taken) {
        try {
          const p = await preparePhoto(file, photoCodec);
          if (p.blob.size > maxBytes.current) {
            setError(PHOTO_TOO_BIG);
            continue;
          }
          if (attachedRef.current.length >= max) break;
          setAttached([...attachedRef.current, p]);
        } catch (e) {
          setError(e instanceof Error && e.message ? e.message : UNREADABLE_PHOTO);
        }
      }
    },
    [photoCodec, photos, setAttached],
  );

  const detach = useCallback((id: string) => setAttached(attachedRef.current.filter((p) => p.id !== id)), [setAttached]);

  /** Stop everything: the answer (kept as cut), the voice, and tonight's letter. */
  const stop = useCallback(() => {
    cut();
    // An answer that finished and is being saved is not spoken, and sends no letter, after a Stop.
    seq.current++;
    voiceRef.current?.hush();
    const l = letter.current;
    if (l) {
      letter.current = null;
      l.abort();
      // What was said during the letter is not sent behind the player's Stop: it goes back into the box.
      const line = heldRef.current;
      const out = heldPhotos.current;
      heldPhotos.current = [];
      if (out.length) setAttached([...out, ...attachedRef.current]);
      if (line) {
        setHeld(null);
        setDraft((d) => joinHeard(line, d));
        setNotice(LETTER_STOPPED_HELD_NOTICE);
      } else setNotice(LETTER_STOPPED_NOTICE);
    }
  }, [cut, setAttached, setHeld]);

  // A line said before the host answered goes once it has: to Claude, or back into the box.
  useEffect(() => {
    if (!ready) return;
    const line = waiting.current;
    const out = waitingPhotos.current;
    if (!line && !out.length) return;
    waiting.current = null;
    waitingPhotos.current = [];
    setNotice((n) => (n === CONNECTING_NOTICE ? undefined : n));
    // Put back where ask finds their thumbnails, then sent with the line.
    if (out.length) setAttached([...attachedRef.current, ...out]);
    ask(line ?? '', { images: out.map((p) => p.blob), photoIds: out.map((p) => p.id) });
  }, [ready, sampler, ask]);

  /**
   * Clear chat: the answer and the voice stop, and a marker goes into today's talk note, so the talk on
   * screen and the turns sent to Claude start empty on every device. The words stay in the note for
   * tonight's letter; what was logged stays logged. Proposals waiting for a yes stay: their turn is a
   * count that never goes back, so a yes said after the clear still counts as later.
   */
  const clearTalk = useCallback(async () => {
    cut();
    seq.current++;
    voiceRef.current?.hush();
    setError(undefined);
    setNotice(undefined);
    setKept([]);
    const today = freshDate();
    await queueSave(() => noteRepo.revise(today, 'rant', isTalk, (current) => clearTalkText(current, new Date()), { create: false }));
  }, [cut, freshDate, queueSave]);

  const voice = useVoice({
    // Photos attached while talking go with the next thing said.
    onUtterance: (text, from) => {
      const a = attachedRef.current;
      // "note: call the bank Friday" is kept as a jot, with no call. A photo waiting goes with a real line.
      const jotted = a.length ? undefined : jotFromSpeech(text);
      if (jotted) {
        void jot(jotted);
        return;
      }
      ask(text, { byVoice: from !== 'talk', ...(a.length ? { images: a.map((p) => p.blob), photoIds: a.map((p) => p.id) } : {}) });
    },
    onLeftover: (text) => setDraft((d) => joinHeard(d, text)),
    onStop: stop,
  });
  voiceRef.current = voice;

  // Space opens and closes the microphone from anywhere in the game that is not a control (and stops
  // the voice in the same press); not on the onboarding, or while the page waits for the Claude save.
  // Esc stops everything, unless something else used it: a sheet or menu it closed, or a field that
  // uses Esc itself (the conversation's own box still stops an answer being written).
  const realGame = !!profile?.onboardedAt && profile.settings.demo !== true;
  const loadingSave = isHosted() && !realGame && boot !== 'ready';
  const canSpace = voice.canListen && !!profile?.onboardedAt && !pathname.startsWith('/onboarding') && !loadingSave;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.code === 'Escape') {
        if (e.defaultPrevented) return;
        const inFlight = !!flight.current || !!letter.current;
        if (!inFlight && !voiceRef.current?.speaking) return;
        if (takesEsc(e.target) && !(inFlight && isComposer(e.target))) return;
        // A sheet or menu listening on the window after this one may still take this Esc: decide once
        // every listener has had it.
        window.setTimeout(() => {
          if (!e.defaultPrevented) stop();
        }, 0);
        return;
      }
      if (!canSpace || e.code !== 'Space' || e.repeat || e.metaKey || e.ctrlKey || e.altKey || inControl(e.target)) return;
      e.preventDefault();
      voiceRef.current?.toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canSpace, stop]);

  useEffect(
    () => () => {
      flight.current?.controller.abort();
      letter.current?.abort();
    },
    [],
  );

  const setEffortMode = useCallback((next: EffortMode) => {
    setEffortModeState(next);
    try {
      localStorage.setItem(EFFORT_MODE_KEY, next);
    } catch {
      /* lasts for this visit only */
    }
  }, []);

  const keepGame = useCallback((summary: string) => {
    setKept((prev) => [...prev, { shelf: 'game', text: summary, id: ++keptId.current, turn: lastLine() }]);
  }, [lastLine]);

  const applyPending = useCallback(
    async (id: string) => {
      const list = live.current.pending;
      const at = list.findIndex((p) => p.id === id);
      if (at < 0) return;
      const change = list[at]!;
      // Out of the list before anything is awaited: a second press or a spoken yes finds nothing to apply.
      setPending(list.filter((p) => p.id !== id));
      setError(undefined);
      try {
        await applyChange(change.change, freshDate());
        keepGame(change.summary);
      } catch (e) {
        const cur = live.current.pending;
        setPending([...cur.slice(0, at), change, ...cur.slice(at)]);
        setError(e instanceof Error ? `${change.summary}: ${e.message}` : 'That change could not be saved.');
      }
    },
    [freshDate, keepGame, setPending],
  );

  const applyAllPending = useCallback(async () => {
    const batch = live.current.pending;
    if (!batch.length) return;
    setPending([]);
    setError(undefined);
    const failed: PendingChange[] = [];
    const why: string[] = [];
    for (const p of batch) {
      try {
        await applyChange(p.change, freshDate());
        keepGame(p.summary);
      } catch (e) {
        failed.push(p);
        why.push(`${p.summary}: ${e instanceof Error ? e.message : 'could not be saved'}`);
      }
    }
    if (failed.length) {
      setPending([...failed, ...live.current.pending]);
      setError(`Not saved: ${why.join('; ')}`);
    }
  }, [freshDate, keepGame, setPending]);

  const dropPending = useCallback((id: string) => setPending(live.current.pending.filter((p) => p.id !== id)), [setPending]);
  const dropAllPending = useCallback(() => setPending([]), [setPending]);

  const thinking = writing !== null || night !== null;
  const mood: OrbMood =
    voice.mode === 'talk'
      ? 'listening'
      : voice.mode === 'chat'
        ? voice.heard
          ? 'listening'
          : voice.speaking
            ? 'speaking'
            : thinking
              ? 'thinking'
              : 'listening'
        : voice.mode === 'wake'
          ? voice.awake
            ? 'listening'
            : voice.speaking
              ? 'speaking'
              : thinking
                ? 'thinking'
                : 'armed'
          : thinking
            ? 'thinking'
            : voice.speaking
              ? 'speaking'
              : 'idle';

  const session: VoiceSession = {
    date,
    ready,
    online: !!sampler,
    canAct,
    voice,
    mood,
    turns,
    writing,
    night,
    held,
    kept,
    pending,
    focus,
    error,
    notice,
    answeredBy,
    repliedAt,
    busy: thinking,
    effort: effortMode === 'auto' ? EFFORT_OF_PACE[lastPace] : effortMode,
    pace: effortMode === 'auto' ? lastPace : PACE_OF_MODE[effortMode],
    answerPace: writing === null ? answerPace : null,
    thinkDeeper: () => ask(THINK_DEEPER_LINE, { pace: 'deep' }),
    setEffort: setEffortMode,
    effortMode,
    setEffortMode,
    draft,
    setDraft,
    // A line sent from a screen opens the conversation there, so he sees the answer. (Lines the microphone
    // hears go through the inner `ask`: the dock's pill shows them, as before.)
    ask: askHere,
    photos,
    attached,
    attach,
    detach,
    looking: writing !== null && flightPhotos > 0,
    stop,
    applyPending,
    applyAllPending,
    dropPending,
    dropAllPending,
    needsSetup,
    freshStart,
    clearTalk,
    toFile,
    jot,
    fileJots: () => ask(FILE_JOTS_LINE),
    canJotFailed,
    keepAsJot,
    jotFrom,
    talkOpen,
    talkOpeners,
    openTalk,
    closeTalk,
  };

  return <VoiceSessionContext.Provider value={session}>{children}</VoiceSessionContext.Provider>;
}
