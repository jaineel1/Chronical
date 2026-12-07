import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { applyHealthLine } from '@/features/health/apply';
import { healthFiledText } from '@/features/health/filedText';
import type { SampleEffort } from '@/lib/claude/host';
import { KeptChip } from './bits';

import type { KeptItem, VoiceSession } from './sessionContext';
import { Orb } from './Orb';
import { looksLikeImage, readThumb, type PreparedPhoto } from './photos';
import { ORB_PX, isActive } from './orbState';
import { CLEAR_CHAT_QUESTION, CUT_IN_HINT, JOT_NOTICE, chatHint, deviceVoiceText, isBusy, micAction, statusOf, toFileText, wakeHelp } from './talkText';
import { CloseIcon, DownIcon, MicIcon, SendIcon, StopIcon, TuneIcon } from './ui/icons';
import { fromOf } from './ui/inboxFrom';
import { Markdown } from './ui/markdown';
import { KEYBOARD_TALK_LINE, useKeyboardTalk } from './ui/useKeyboardTalk';
import './console.css';

export const OPENERS = ['Check in on my day', 'What do I do now', 'How am I doing', 'Plan my day', 'What is my potential'] as const;

export function greeting(now: Date): string {
  const h = now.getHours();
  return h >= 4 && h < 12 ? 'Good morning' : h >= 12 && h < 17 ? 'Good afternoon' : h >= 17 && h < 22 ? 'Good evening' : 'Still up';
}

/** Seconds since `running` became true; 0 while it is false. Ticks once a second. */
function useElapsed(running: boolean): number {
  const [start, setStart] = useState<number | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running) {
      setStart(null);
      return;
    }
    setStart(Date.now());
    const t = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, [running]);
  return start === null ? 0 : (Date.now() - start) / 1000;
}

/** What to say under the status while Claude thinks: honest about the wait, and that cutting in works. */
function thinkingHint(s: VoiceSession, elapsed: number): string {
  if (s.night !== null) return 'The letter takes a minute or two. You can keep talking.';
  if (elapsed < 12) return 'Reading the whole game before it answers.';
  if (elapsed < 40) return 'An answer that files things can take a minute. What it keeps shows up below as it goes.';
  return 'Still working. Say or type something new to cut in.';
}

function PhotoIcon() {
  return (
    <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <circle cx="9" cy="10" r="1.75" />
      <path d="M21 15.5l-4.5-4.5L8 19.5" />
    </svg>
  );
}

/** The photos sent with a line: their thumbnails from this device, or a "Photo" chip where there is none. */
function SentPhotos({ ids }: { ids: readonly string[] }) {
  return (
    <span className="flex max-w-[85%] flex-wrap justify-end gap-1.5" data-testid="you-photos">
      {ids.map((id, i) => {
        const url = readThumb(id);
        return url ? (
          <img
            key={`${id}-${i}`}
            src={url}
            alt={ids.length > 1 ? `Photo ${i + 1} you sent` : 'Photo you sent'}
            className="h-24 max-w-[160px] rounded-inner object-cover"
            data-testid="you-photo"
          />
        ) : (
          <span key={`${id}-${i}`} className="inline-flex h-7 items-center gap-1.5 rounded-chip bg-slate-2 px-2.5 text-[12px] text-ash-2" data-testid="you-photo-chip">
            <PhotoIcon />
            Photo
          </span>
        );
      })}
    </span>
  );
}

/** Photos attached for the next line, above the text field, each with a way to take it off. */
function Attached({ photos, onRemove }: { photos: readonly PreparedPhoto[]; onRemove(id: string): void }) {
  if (!photos.length) return null;
  return (
    <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label="Photos to send" data-testid="attached">
      {photos.map((p, i) => (
        <li key={p.id} className="relative h-16 w-16" data-testid="attached-photo">
          {p.thumb ? (
            <img src={p.thumb} alt={`Photo ${i + 1} to send`} className="h-16 w-16 rounded-inner object-cover" />
          ) : (
            <span className="grid h-16 w-16 place-items-center rounded-inner bg-slate-2 text-[12px] text-ash-2">Photo</span>
          )}
          <button
            type="button"
            onClick={() => onRemove(p.id)}
            aria-label={`Remove photo ${i + 1}`}
            className="absolute -top-3 -right-3 grid h-11 w-11 cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0 text-chalk"
            data-testid="attached-remove"
          >
            <span className="grid h-6 w-6 place-items-center rounded-full bg-coal">
              <CloseIcon size={14} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Dots() {
  return (
    <span className="cv-dots inline-flex items-center" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

function Wave({ ink = false }: { ink?: boolean }) {
  return (
    <span className={`cv-wave ${ink ? 'cv-wave-ink' : ''}`} aria-hidden="true">
      {Array.from({ length: 7 }, (_, i) => (
        <i key={i} />
      ))}
    </span>
  );
}

function Chips({ items, onNavigate }: { items: KeptItem[]; onNavigate?: () => void }) {
  if (!items.length) return null;
  return (
    <ul className="cv-chips m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Kept from this" data-testid="kept">
      {items.map((k) => (
        <li key={k.id} className="max-w-full">
          <KeptChip shelf={k.shelf} text={k.text} label={k.label} path={k.path} onOpen={onNavigate} />
        </li>
      ))}
    </ul>
  );
}

/** Changes Claude proposed, each waiting for a yes: numbered, so they can be named by voice. */
export function PendingTile({ session: s, inset = false }: { session: VoiceSession; inset?: boolean }) {
  const [working, setWorking] = useState(false);
  if (!s.pending.length) return null;
  const run = async (fn: () => Promise<void> | void) => {
    // Inside the press (iOS): the device's voice stays unlocked for what Claude says next.
    s.voice.unlock();
    setWorking(true);
    try {
      await fn();
    } finally {
      setWorking(false);
    }
  };
  const applyAll = () =>
    run(async () => {
      if (s.applyAllPending) await s.applyAllPending();
      else for (const p of [...s.pending]) await s.applyPending(p.id);
    });
  const dropAll = () => {
    if (s.dropAllPending) s.dropAllPending();
    else for (const p of [...s.pending]) s.dropPending(p.id);
  };
  const many = s.pending.length > 1;
  return (
    <section className={`cv-in flex flex-col gap-3 p-4 ${inset ? 'rounded-inner bg-coal' : 'tile'}`} aria-label="Waiting for your yes" data-testid="pending">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="m-0 font-display text-[17px] font-semibold">Waiting for your yes</h3>
        <span className="text-[13px] text-ash">{s.pending.length === 1 ? '1 change' : `${s.pending.length} changes`}</span>
      </div>
      <ol className="m-0 flex list-none flex-col p-0">
        {s.pending.map((p, i) => (
          <li key={p.id} className="flex flex-col gap-2 border-t border-line py-3 first:border-t-0 first:pt-0" data-testid="pending-row">
            <span className="flex gap-3">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-slate-2 text-[13px] tabular-nums">{i + 1}</span>
              <span className="min-w-0 pt-0.5">{p.summary}</span>
            </span>
            <span className="flex gap-2 pl-9">
              <button
                type="button"
                disabled={working}
                onClick={() => void run(() => s.applyPending(p.id))}
                aria-label={`Apply change ${i + 1}: ${p.summary}`}
                className="h-11 cursor-pointer rounded-full border-0 bg-slate-2 px-4 text-chalk disabled:opacity-50"
                data-testid="pending-apply"
              >
                Apply
              </button>
              <button
                type="button"
                disabled={working}
                onClick={() => s.dropPending(p.id)}
                aria-label={`Drop change ${i + 1}: ${p.summary}`}
                className="h-11 cursor-pointer rounded-full border-0 bg-transparent px-3 text-ash underline underline-offset-4 disabled:opacity-50"
              >
                Drop
              </button>
            </span>
          </li>
        ))}
      </ol>
      {many ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <button
            type="button"
            disabled={working}
            onClick={() => void applyAll()}
            className="h-11 cursor-pointer rounded-full border-0 bg-chalk px-5 font-medium text-coal disabled:opacity-50"
            data-testid="pending-apply-all"
          >
            Apply all
          </button>
          <button
            type="button"
            disabled={working}
            onClick={dropAll}
            className="h-11 cursor-pointer rounded-full border-0 bg-transparent px-3 text-ash underline underline-offset-4 disabled:opacity-50"
            data-testid="pending-drop-all"
          >
            Drop all
          </button>
        </div>
      ) : null}
      <p className="m-0 text-[13px] text-ash">
        {many ? 'Say yes, or name the ones you want by number.' : 'Say yes, or press Apply.'} Nothing in the game changes before that.
      </p>
    </section>
  );
}

/** The Speed control. The stored keys stay the old effort keys: low is Fast, medium Balanced, high Deep. */
const EFFORT_LABEL = {
  auto: 'Auto',
  low: 'Fast',
  medium: 'Balanced',
  high: 'Deep',
} as const;

/** One honest line for each setting. */
const SPEED_NOTE = {
  auto: 'Picks per line: fast for logging and lookups, balanced for questions, feelings and long lines, deep for plans.',
  low: 'Light thinking and a shorter history. A line to log is done in a few seconds, usually in one step.',
  medium: 'The same model with your full history. A few seconds; good for most talk.',
  high: 'Opus, thinking first. Best for plans and reviews; about 10 seconds or more.',
} as const;

const PACE_WORD = { quick: 'fast', steady: 'balanced', deep: 'deep' } as const;

/** Voice speeds the host and the device voice take. */
const VOICE_RATES = [
  { rate: 1, label: 'Normal' },
  { rate: 1.25, label: 'Fast' },
  { rate: 1.5, label: 'Faster' },
] as const;

/** An on and off switch in the settings. */
function Switch({ on, onChange, label, testId }: { on: boolean; onChange(on: boolean): void; label: string; testId: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`h-9 min-w-[52px] shrink-0 cursor-pointer rounded-full border-0 px-4 text-[13px] ${on ? 'bg-chalk text-coal' : 'bg-slate-2 text-chalk'}`}
      data-testid={testId}
    >
      {on ? 'On' : 'Off'}
    </button>
  );
}

/** "Clear chat", in two steps inside the page (the sandbox blocks the browser's own dialogs). */
export function ClearChat({ clear, onDone, className = '' }: { clear(): Promise<void>; onDone?(): void; className?: string }) {
  const [asking, setAsking] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string>();
  async function run() {
    setWorking(true);
    setError(undefined);
    try {
      await clear();
      setAsking(false);
      onDone?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The talk was not cleared. Try again.');
    } finally {
      setWorking(false);
    }
  }
  if (!asking)
    return (
      <button
        type="button"
        onClick={() => setAsking(true)}
        className={`h-9 shrink-0 cursor-pointer rounded-full border-0 bg-slate-2 px-4 text-[13px] text-chalk ${className}`}
        data-testid="clear-chat"
      >
        Clear chat
      </button>
    );
  return (
    <div className={`flex flex-col gap-2 ${className}`} data-testid="clear-chat-panel">
      <p className="m-0 text-[13px] text-chalk">{CLEAR_CHAT_QUESTION}</p>
      {error ? <p className="m-0 text-[13px] text-bad">{error}</p> : null}
      <span className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void run()}
          disabled={working}
          className="h-11 cursor-pointer rounded-full border-0 bg-chalk px-4 font-medium text-coal disabled:opacity-60"
          data-testid="clear-chat-confirm"
        >
          {working ? 'Clearing' : 'Clear chat'}
        </button>
        <button type="button" onClick={() => setAsking(false)} disabled={working} className="h-11 cursor-pointer rounded-full border-0 bg-slate-2 px-4 text-chalk">
          Keep it
        </button>
      </span>
    </div>
  );
}

/** How Claude answers: hands-free or not, spoken or not, which voice, how long it thinks; and Clear chat. */
function Settings({ session: s, inset, onCleared }: { session: VoiceSession; inset: boolean; onCleared(): void }) {
  const v = s.voice;
  const modes: readonly ('auto' | SampleEffort)[] = ['auto', 'low', 'medium', 'high'];
  const current = s.effortMode;
  const pick = (m: 'auto' | SampleEffort) => s.setEffortMode(m);
  const row = 'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line py-2.5 first:border-t-0 first:pt-0';
  const label = 'flex min-w-0 flex-1 flex-col';
  const note = 'text-[13px] text-ash';
  const d = v.device;
  return (
    <div className={`cv-in flex flex-col rounded-inner p-4 ${inset ? 'bg-coal' : 'bg-slate'}`} data-testid="voice-settings">
      {v.canListen ? (
        <div className={row}>
          <span className={label}>
            <span>Hands-free</span>
            <span className={note}>
              {v.handsFree
                ? 'One press starts a conversation: talk, pause, listen, talk again. Say goodbye or press again to end.'
                : 'One press for each thing you say; the answer comes in Claude\'s voice.'}
            </span>
          </span>
          <Switch on={v.handsFree} onChange={v.setHandsFree} label="Hands-free" testId="hands-free" />
        </div>
      ) : null}
      <div className={row}>
        <span className={label}>
          <span>Device voice</span>
          <span className={note} data-testid="device-voice-state" data-works={d.available ? String(d.works) : 'none'}>
            {deviceVoiceText(v)}
          </span>
        </span>
        {d.voices.length > 1 ? (
          <select
            aria-label="Device voice"
            value={d.voiceId ?? ''}
            onChange={(e) => d.setVoice(e.target.value)}
            className="h-9 max-w-[220px] cursor-pointer rounded-full border-0 bg-slate-2 px-3 text-[13px] text-chalk"
            data-testid="device-voice"
          >
            {d.voices.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      {v.canSpeak ? (
        <div className={row}>
          <span className={label}>
            <span>Spoken replies</span>
            {!v.hostVoice ? <span className={note}>Read aloud in the device's voice.</span> : null}
          </span>
          <Switch on={v.speakOn} onChange={v.setSpeakOn} label="Spoken replies" testId="speak-replies" />
        </div>
      ) : null}
      {v.canSpeak && v.setRate ? (
        <div className={row}>
          <span className={label}>
            <span>Voice speed</span>
            <span className={note}>How fast answers are read aloud, in Claude's voice and the device's.</span>
          </span>
          <span role="radiogroup" aria-label="Voice speed" className="flex rounded-full bg-slate-2 p-1">
            {VOICE_RATES.map((r) => (
              <button
                key={r.rate}
                type="button"
                role="radio"
                aria-checked={v.rate === r.rate}
                onClick={() => v.setRate!(r.rate)}
                className={`h-11 min-w-[52px] cursor-pointer rounded-full border-0 px-3 text-[13px] ${v.rate === r.rate ? 'bg-chalk text-coal' : 'bg-transparent text-chalk'}`}
                data-testid={`voice-rate-${r.rate}`}
              >
                {r.label}
              </button>
            ))}
          </span>
        </div>
      ) : null}
      {v.hostVoice ? (
        <div className={row}>
          <span className={label}>
            <span>Claude's voice</span>
            <span className={note}>For one thing said at a time, with hands-free off.</span>
          </span>
          <button type="button" onClick={v.nextVoice} className="h-9 cursor-pointer rounded-full border-0 bg-slate-2 px-4 text-[13px] text-chalk">
            {v.voiceName}, change
          </button>
        </div>
      ) : null}
      {v.canListen ? (
        <div className={row}>
          <span className={label}>
            <span>Sounds</span>
            <span className={note}>A short tone when Claude takes what you said, and when it listens again.</span>
          </span>
          <Switch on={v.sounds} onChange={v.setSounds} label="Sounds" testId="sounds" />
        </div>
      ) : null}
      <div className={row}>
        <span className="flex flex-col">
          <span>Speed</span>
          <span className={note} data-testid="effort-note">
            {current === 'auto' && s.turns.some((t) => t.who === 'gm')
              ? `${SPEED_NOTE.auto} The last line got ${s.pace ? PACE_WORD[s.pace] : EFFORT_LABEL[s.effort].toLowerCase()}.`
              : SPEED_NOTE[current]}
          </span>
        </span>
        <span role="radiogroup" aria-label="Speed" className="flex rounded-full bg-slate-2 p-1">
          {modes.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={current === m}
              onClick={() => pick(m)}
              className={`h-11 min-w-[52px] cursor-pointer rounded-full border-0 px-3 text-[13px] ${current === m ? 'bg-chalk text-coal' : 'bg-transparent text-chalk'}`}
              data-testid={`effort-${m}`}
            >
              {EFFORT_LABEL[m]}
            </button>
          ))}
        </span>
      </div>
      {s.turns.length ? (
        <div className={row}>
          <span className={label}>
            <span>Clear chat</span>
            <span className={note}>Start the talk empty. The words stay in today's notes.</span>
          </span>
          <ClearChat clear={s.clearTalk} onDone={onCleared} />
        </div>
      ) : null}
      {v.canListen ? (
        <p className={`${row} m-0 text-[13px] text-ash`}>
          Space starts and ends {v.handsFree ? 'a conversation' : 'what you say'} from any screen. With Hey Claude on, the microphone stays open for the phrase, and
          answers are {v.device.available && v.device.works !== false ? "spoken in the device's voice" : 'shown, not spoken'}.
        </p>
      ) : null}
    </div>
  );
}

/**
 * The conversation with Claude, like a chat: the player's lines in bone bubbles on the right, Claude's
 * replies as plain text with simple markdown, what was kept and where under each reply, changes
 * waiting for a yes, and a composer that never locks. `layout` is 'sheet' on a phone (with a close
 * button) and 'column' beside the tiles on a wide screen.
 */
export function Conversation({
  session: s,
  layout,
  name,
  now,
  onClose,
  onNavigate,
  intro,
  openers,
  textRef,
  setup = false,
}: {
  session: VoiceSession;
  layout: 'sheet' | 'column';
  name: string;
  now: Date;
  onClose?: () => void;
  /**
   * A kept chip opened its screen. Defaults to `onClose` (a sheet gets out of the way); the floating panel
   * stays open across screens and passes its own.
   */
  onNavigate?: () => void;
  /** A line shown above the talk, such as what "Start fresh" did. */
  intro?: ReactNode;
  /** Lines to start with; the defaults when not given. */
  openers?: readonly string[];
  textRef?: React.RefObject<HTMLTextAreaElement | null>;
  /** No routines and no goals yet: the empty talk invites the setup. */
  setup?: boolean;
}) {
  const v = s.voice;
  const navigated = onNavigate ?? onClose;
  const busy = isBusy(s);
  const thinking = s.mood === 'thinking' || (busy && !s.writing);
  const elapsed = useElapsed(busy);
  const [settings, setSettings] = useState(false);
  const [ideas, setIdeas] = useState(false);
  const own = useRef<HTMLTextAreaElement>(null);
  const text = textRef ?? own;
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const empty = s.turns.length === 0 && s.writing === null && !s.held;
  const big = s.mood === 'listening' || s.mood === 'armed' || (v.mode === 'chat' && !s.writing) || (busy && !s.writing && isActive(s.mood)) || empty;
  // Settings take the stage's place, so they open where they can be seen, at any length of talk.
  const stage = big && !settings;
  const stagePx = layout === 'column' ? ORB_PX.stageDesktop : ORB_PX.stage;
  const lines = openers ?? OPENERS;
  const showOpeners = s.online && (empty || ideas || !!intro);
  const shown = s.attached ?? [];
  const canPhoto = !!s.photos?.can && !!s.attach;
  const photoCount = s.looking ? Math.max(1, s.turns[s.turns.map((t) => t.who).lastIndexOf('you')]?.photos?.length ?? 1) : 0;
  const status = s.looking && !s.writing && s.mood === 'thinking' ? (photoCount > 1 ? 'Looking at the photos' : 'Looking at the photo') : statusOf(s, elapsed);
  const fileRef = useRef<HTMLInputElement>(null);
  const [healthNote, setHealthNote] = useState('');
  const [dragging, setDragging] = useState(false);
  /** A hands-free conversation or "Hey Claude" is on: the microphone stays open between turns. */
  const conversing = v.mode === 'chat' || v.mode === 'wake';
  /** No microphone in this view: the mic button talks through the keyboard's own dictation. */
  const kt = useKeyboardTalk({
    session: s,
    field: text,
    onSent: () => {
      setIdeas(false);
      stick.current = true;
    },
  });
  /** The composer's one ember button: the microphone where there is one, else Send. */
  const micShown = v.canListen || kt.available;

  // Keep the newest words in view while the player is at the bottom.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  });

  function send(e?: FormEvent) {
    e?.preventDefault();
    const line = s.draft.trim();
    const photos = shown;
    if (!line && !photos.length) return;
    // The press on Send lets the device's voice read the answer where the host has none.
    v.unlock();
    s.setDraft('');
    kt.settle();
    kt.refocus();
    setIdeas(false);
    stick.current = true;
    if (photos.length) {
      s.ask(line, { images: photos.map((p) => p.blob), photoIds: photos.map((p) => p.id) });
      return;
    }
    if (!/^health\b/i.test(line)) {
      setHealthNote('');
      s.ask(line);
      return;
    }
    // A line from the Health shortcut is filed as numbers here; anything else goes to Claude.
    void applyHealthLine(line, { today: s.date }).then(
      (r) => {
        if (!r) return s.ask(line);
        setHealthNote(healthFiledText(r.kept, r.refused));
      },
      () => s.ask(line),
    );
  }

  const images = (list: FileList | readonly File[] | null | undefined): File[] => Array.from(list ?? []).filter((f) => looksLikeImage(f));

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    if (!canPhoto) return;
    const files = images(e.clipboardData?.files);
    if (!files.length) return;
    // A pasted image is attached; any text pasted with it is left out.
    e.preventDefault();
    void s.attach(files);
  }

  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
  const drop = canPhoto
    ? {
        onDragOver: (e: DragEvent<HTMLDivElement>) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          setDragging(true);
        },
        onDragLeave: (e: DragEvent<HTMLDivElement>) => {
          if (e.currentTarget === e.target) setDragging(false);
        },
        onDrop: (e: DragEvent<HTMLDivElement>) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          setDragging(false);
          const files = images(e.dataTransfer.files);
          if (files.length) void s.attach(files);
        },
      }
    : {};

  /** Jot is offered for words alone: a photo does not go with a jot. */
  const canJot = !!s.jot && !!s.draft.trim() && !shown.length;

  function jot() {
    const line = s.draft.trim();
    if (!s.jot || !line || shown.length) return;
    s.setDraft('');
    kt.settle();
    kt.refocus();
    setIdeas(false);
    stick.current = true;
    void s.jot(line);
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
      return;
    }
    // Ctrl+J or Cmd+J keeps the line as a jot; Enter still sends.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'j' || e.key === 'J')) {
      e.preventDefault();
      jot();
    }
  }

  // The text box grows with what is typed, up to about five lines.
  useLayoutEffect(() => {
    const el = text.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(140, el.scrollHeight)}px`;
  }, [s.draft, text]);

  const ask = (line: string) => {
    // A starter chip is a press: the device's voice is unlocked inside it, for the answer.
    v.unlock();
    setIdeas(false);
    stick.current = true;
    s.ask(line);
  };

  // Where each line's kept things show: under Claude's reply to it, or under the line while no reply has come.
  const lastYou = s.turns.map((t) => t.who).lastIndexOf('you');
  const lastGm = s.turns.map((t) => t.who).lastIndexOf('gm');
  /** The newest jot Claude has not filed: the notice sits under it. */
  const lastJot = s.turns.findLastIndex((t, i) => i > lastGm && t.who === 'you' && t.jot === true);
  const toFile = s.toFile ?? 0;
  const keptFor = (i: number) => s.kept.filter((k) => k.turn === i);
  const streaming = s.writing !== null;
  // A line said while tonight's letter is written waits for the letter (being added to the session).
  const held = s.held;

  let sub: ReactNode = null;
  if (s.mood === 'listening') {
    sub = v.heard ? (
      <p className="cv-heard m-0 max-w-[30ch] font-display text-[22px] font-semibold leading-snug" data-testid="heard">
        {v.heard}
      </p>
    ) : (
      <span className="max-w-[36ch] text-ash">{v.mode === 'wake' ? 'Go on.' : v.mode === 'chat' && !s.turns.length ? chatHint(v) : 'Go on. A pause sends it.'}</span>
    );
  } else if (s.mood === 'armed') {
    sub = (
      <span className="max-w-[36ch] text-ash">
        The microphone is open. Only what follows "Hey Claude" is taken, and answers are{' '}
        {v.answersSpoken ? "spoken in the device's voice" : 'shown, not spoken'}.
      </span>
    );
  } else if (s.mood === 'speaking' && conversing) {
    sub = (
      <span className="text-ash" data-testid="cut-in-hint">
        {CUT_IN_HINT}
      </span>
    );
  } else if (thinking && !s.writing) {
    sub = <span className="max-w-[36ch] text-ash">{thinkingHint(s, elapsed)}</span>;
  } else if (empty) {
    sub = (
      <span className="flex max-w-[38ch] flex-col gap-1">
        <span className="font-display text-[22px] font-semibold leading-snug text-chalk" data-testid="greeting">
          {greeting(now)}
          {name ? `, ${name}` : ''}.
        </span>
        <span className="text-ash">
          {!s.ready
            ? 'Waking up.'
            : !s.online
              ? 'Claude is not on this page. The tiles are live; talking needs this page open on claude.ai, signed in.'
              : setup
                ? 'The slate is clear. Tell Claude what you want, and it sets up your goals and routines with you.'
                : v.canListen
                  ? 'Say how the day is going, or ask anything. Everything you say is kept, and you see where.'
                  : kt.available
                    ? 'No microphone in this view, so tap the mic below and talk with your keyboard’s dictation, or type. Everything you say is kept, and you see where.'
                    : 'No microphone in this view, so type to Claude here. Your keyboard’s dictation works too. Everything you say is kept, and you see where.'}
        </span>
      </span>
    );
  }

  return (
    <div
      className={`flex h-full min-h-0 flex-col ${layout === 'column' ? 'tile overflow-hidden' : 'bg-coal'} ${dragging ? 'outline-2 -outline-offset-2 outline-ember outline-dashed' : ''}`}
      data-testid="conversation"
      data-keyboard-talk={kt.on ? 'on' : undefined}
      onPointerDown={kt.on ? kt.tap : undefined}
      {...drop}
    >
      {/* Header: the orb, who and what, the wake toggle, settings, close. */}
      <div className={`flex shrink-0 items-center gap-2 px-4 ${layout === 'sheet' ? 'pt-[calc(env(safe-area-inset-top)+10px)]' : 'pt-4'} pb-2`}>
        {stage ? null : <Orb mood={s.mood} size={ORB_PX.compact} />}
        <span className="flex min-w-0 flex-1 flex-col pl-1">
          <span className="font-display text-[17px] font-semibold leading-tight">Claude</span>
          {stage ? null : (
            <span className="line-clamp-2 text-[13px] leading-tight text-ash" data-testid="voice-status" aria-live="polite">
              {status}
            </span>
          )}
        </span>
        {v.canListen ? (
          <button
            type="button"
            onClick={v.toggleWake}
            aria-pressed={v.mode === 'wake'}
            className={`inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-full border-0 px-3.5 text-[13px] ${v.mode === 'wake' ? 'bg-chalk text-coal' : 'bg-slate-2 text-chalk'}`}
            data-testid="wake"
          >
            <i className={`inline-block h-2 w-2 rounded-full ${v.mode === 'wake' ? 'bg-ember' : 'bg-ash'}`} aria-hidden="true" />
            Hey Claude
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => setSettings((x) => !x)}
          aria-expanded={settings}
          aria-label="Voice and thinking settings"
          className={`grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full border-0 ${settings ? 'bg-chalk text-coal' : 'bg-slate-2 text-chalk'}`}
          data-testid="settings-toggle"
        >
          <TuneIcon />
        </button>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close the conversation"
            className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-slate-2 text-chalk"
            data-testid="conversation-close"
          >
            <DownIcon />
          </button>
        ) : null}
      </div>
      {toFile > 0 ? (
        <div className="flex shrink-0 items-center justify-between gap-3 px-4 pb-2" data-testid="to-file">
          <span className="text-[13px] text-chalk" data-testid="to-file-count">
            {toFileText(toFile)}
          </span>
          {s.fileJots ? (
            <button
              type="button"
              onClick={() => {
                stick.current = true;
                s.fileJots?.();
              }}
              disabled={!s.online}
              className="h-11 shrink-0 cursor-pointer rounded-full border-0 bg-slate-2 px-4 text-[13px] text-chalk disabled:cursor-default disabled:text-ash-2"
              data-testid="file-now"
            >
              File now
            </button>
          ) : null}
        </div>
      ) : null}
      {v.mode === 'wake' ? (
        <p className="m-0 shrink-0 px-4 pb-2 text-[13px] text-ash" data-testid="wake-help">
          {wakeHelp(v)}
        </p>
      ) : null}

      {settings ? (
        <div className="max-h-[60%] shrink-0 overflow-y-auto px-4 pb-3">
          <Settings session={s} inset={layout === 'column'} onCleared={() => setSettings(false)} />
        </div>
      ) : null}

      {stage ? (
        <div className="flex shrink-0 flex-col items-center gap-3 px-4 pt-2 pb-4 text-center" aria-live="polite" data-testid="voice-stage">
          <Orb mood={s.mood} size={stagePx} />
          <span className="flex items-center gap-3 font-display text-[17px] font-semibold" data-testid="voice-status">
            {status}
            {s.mood === 'listening' ? <Wave /> : null}
          </span>
          {sub}
          {v.mode === 'chat' ? (
            <button
              type="button"
              onClick={v.endListening}
              className="mt-1 inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border-0 bg-slate-2 px-5 text-chalk"
              data-testid="end-chat"
            >
              <CloseIcon />
              End conversation
            </button>
          ) : null}
        </div>
      ) : null}
      {!stage && conversing ? (
        <div className="flex shrink-0 items-center justify-between gap-3 px-4 pb-2" data-testid="chat-bar">
          <span className="text-[13px] text-ash" data-testid={s.mood === 'speaking' ? 'cut-in-hint' : undefined}>
            {s.mood === 'speaking' ? CUT_IN_HINT : v.mode === 'chat' ? 'In a conversation. Say goodbye to end.' : null}
          </span>
          {v.mode === 'chat' ? (
            <button
              type="button"
              onClick={v.endListening}
              className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-full border-0 bg-slate-2 px-4 text-[13px] text-chalk"
              data-testid="end-chat"
            >
              <CloseIcon />
              End
            </button>
          ) : null}
        </div>
      ) : null}
      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1 [mask-image:linear-gradient(to_bottom,transparent,#000_14px)]"
        data-testid="talk-scroll"
      >

        {intro ? <div className="cv-in pb-3">{intro}</div> : null}

        {showOpeners ? (
          <div className={`flex flex-wrap gap-2 pb-4 ${stage && !intro ? 'justify-center' : ''}`} data-testid="openers">
            {lines.map((o) => (
              <button
                key={o}
                type="button"
                onClick={() => ask(o)}
                className="min-h-11 cursor-pointer rounded-full border-0 bg-slate-2 px-4 py-2 text-left text-chalk"
              >
                {o}
              </button>
            ))}
          </div>
        ) : null}

        {s.turns.length || streaming || held ? (
          <ol className="m-0 flex list-none flex-col gap-4 p-0 pb-4" data-testid="talk-turns" aria-label="The talk">
            {s.turns.map((t, i) => {
              if (t.who === 'you') {
                const replied = s.turns[i + 1]?.who === 'gm';
                const chips = replied || (streaming && i === lastYou) ? [] : keptFor(i);
                return (
                  <li key={i} className="flex flex-col items-end gap-2">
                    <span className="sr-only">You said:</span>
                    {t.photos?.length ? <SentPhotos ids={t.photos} /> : null}
                    <p
                      className="m-0 max-w-[85%] whitespace-pre-wrap rounded-[20px] rounded-br-md bg-bone px-4 py-2.5 text-[15px] leading-[1.5] text-bone-ink"
                      data-testid="you-line"
                      data-jot={t.jot ? 'true' : undefined}
                    >
                      {t.text}
                    </p>
                    {t.jot ? (
                      <span className="text-[12px] text-ash" data-testid={i === lastJot ? 'jot-notice' : 'jot-mark'}>
                        {fromOf(s.jotFrom, t.text) ? (
                          <>
                            Jotted <span data-testid="jot-from">{fromOf(s.jotFrom, t.text)}</span>
                            {i === lastJot ? '. Claude files it next time you talk.' : i > lastGm ? '' : ', filed'}
                          </>
                        ) : i === lastJot ? (
                          JOT_NOTICE
                        ) : i > lastGm ? (
                          'Jotted'
                        ) : (
                          'Jotted, filed'
                        )}
                      </span>
                    ) : null}
                    {s.canJotFailed && s.keepAsJot && i === lastYou && !t.jot && !replied && !streaming ? (
                      <button
                        type="button"
                        onClick={() => void s.keepAsJot?.()}
                        className="h-11 cursor-pointer rounded-full border-0 bg-slate-2 px-4 text-[13px] text-chalk"
                        data-testid="keep-as-jot"
                      >
                        Keep it as a jot
                      </button>
                    ) : null}
                    {chips.length ? (
                      <div className="self-start">
                        <Chips items={chips} onNavigate={navigated} />
                      </div>
                    ) : null}
                  </li>
                );
              }
              const chips = s.turns[i - 1]?.who === 'you' ? keptFor(i - 1) : [];
              return (
                <li key={i} className="flex flex-col gap-2" data-testid="claude-line">
                  <span className="sr-only">Claude said:</span>
                  <Markdown text={t.text} />
                  {t.cut ? (
                    <span
                      className="inline-flex items-center gap-1.5 self-start rounded-full border border-dashed border-line px-2.5 py-0.5 text-[12px] text-ash"
                      data-testid="cut-mark"
                    >
                      cut off
                    </span>
                  ) : null}
                  <Chips items={chips} onNavigate={navigated} />
                  {i === lastGm && s.answerPace && s.thinkDeeper && !t.cut ? (
                    <button
                      type="button"
                      onClick={() => {
                        v.unlock();
                        s.thinkDeeper!();
                      }}
                      className="min-h-11 cursor-pointer self-start border-0 bg-transparent p-0 text-[13px] text-ash underline underline-offset-4 hover:text-chalk"
                      data-testid="think-deeper"
                    >
                      Think deeper
                    </button>
                  ) : null}
                </li>
              );
            })}
            {held ? (
              <li className="flex flex-col items-end gap-1.5" data-testid="held-line">
                <span className="sr-only">You said, waiting to be sent:</span>
                <p className="m-0 max-w-[85%] whitespace-pre-wrap rounded-[20px] rounded-br-md border border-dashed border-bone/60 px-4 py-2.5 text-[15px] leading-[1.5] text-chalk">
                  {held}
                </p>
                <span className="text-[12px] text-ash">Sent when tonight's letter is in</span>
              </li>
            ) : null}
            {streaming ? (
              <li className="flex flex-col gap-2" data-testid="writing" aria-live="off">
                {s.writing ? (
                  <Markdown text={s.writing} className="cv-caret" />
                ) : stage ? null : (
                  <span className="flex items-center gap-2.5 text-ash">
                    <Dots />
                    {status}
                  </span>
                )}
                {lastYou >= 0 && s.turns[lastYou + 1]?.who !== 'gm' ? <Chips items={keptFor(lastYou)} onNavigate={navigated} /> : null}
              </li>
            ) : null}
          </ol>
        ) : null}

        <div className="pb-4 empty:hidden">
          <PendingTile session={s} inset={layout === 'column'} />
        </div>
      </div>

      {/* The composer: never locks. While an answer is written it offers Stop, and a new line cuts in. */}
      {healthNote ? (
        <p className="shrink-0 px-4 pb-1 text-[13px] text-ash" role="status" data-testid="health-filed">
          {healthNote}
        </p>
      ) : null}
      <form
        onSubmit={send}
        className={`flex shrink-0 flex-col gap-2 border-t border-line px-4 pt-3 ${layout === 'sheet' ? 'pb-[calc(env(safe-area-inset-bottom)+12px)]' : 'pb-4'}`}
      >
        {s.error ? (
          <p className="m-0 text-[13px] text-bad" role="alert" data-testid="voice-error">
            {s.error}
          </p>
        ) : null}
        {s.notice ? (
          <p className="m-0 self-start rounded-inner bg-slate-2 px-3 py-2 text-[13px] text-chalk" role="status" data-testid="voice-notice">
            {s.notice}
          </p>
        ) : null}
        {v.note ? (
          <p className="m-0 text-[13px] text-ash" role="status" data-testid="voice-note">
            {v.note}
          </p>
        ) : kt.available && !kt.on && layout === 'sheet' && !empty ? (
          <p className="m-0 text-[13px] text-ash" data-testid="keyboard-talk-hint">
            Tap the mic to talk.
          </p>
        ) : null}
        {v.voiceNote ? (
          <p className="m-0 text-[13px] text-ash" role="status" data-testid="voice-none">
            {v.voiceNote}
          </p>
        ) : null}
        {busy ? (
          <p className="m-0 flex items-center gap-2 text-[13px] text-ash" data-testid="cut-hint">
            <Dots />
            {v.canListen ? 'Talk or type to cut in.' : 'Type to cut in.'} Esc stops.
          </p>
        ) : null}
        {kt.on ? (
          <div className="flex items-center justify-between gap-3" role="status" data-testid="keyboard-talk">
            <span className="flex min-w-0 items-center gap-2 text-[13px] text-ash">
              <i className="inline-block h-2 w-2 shrink-0 rounded-full bg-ember" aria-hidden="true" />
              {KEYBOARD_TALK_LINE}
            </span>
            <button
              type="button"
              onClick={kt.stop}
              className="h-11 shrink-0 cursor-pointer rounded-full border-0 bg-transparent px-3 text-[13px] text-chalk underline underline-offset-4"
              data-testid="keyboard-talk-stop"
            >
              Stop
            </button>
          </div>
        ) : null}
        <Attached photos={shown} onRemove={(id) => s.detach(id)} />
        <div className="flex items-end gap-2">
          {canPhoto ? (
            <>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                aria-label="Add a photo"
                title="Add a photo"
                className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center self-center rounded-full border-0 bg-slate-2 text-chalk"
                data-testid="photo-add"
              >
                <PhotoIcon />
              </button>
              <input
                ref={fileRef}
                type="file"
                accept={s.photos.accept || 'image/*'}
                multiple
                hidden
                tabIndex={-1}
                onChange={(e) => {
                  const files = images(e.currentTarget.files);
                  // Cleared, so the same photo can be picked again after it was removed.
                  e.currentTarget.value = '';
                  if (files.length) void s.attach(files);
                }}
                data-testid="photo-input"
              />
            </>
          ) : null}
          <textarea
            ref={text}
            rows={1}
            aria-label="Talk to Claude"
            value={s.draft}
            placeholder={v.canListen || kt.on ? 'Talk or type to Claude' : 'Type to Claude'}
            autoComplete="off"
            enterKeyHint="send"
            onChange={(e) => {
              s.setDraft(e.target.value);
              kt.input(e.target.value);
            }}
            {...kt.field}
            onKeyDown={onKey}
            onPaste={onPaste}
            className="min-h-12 flex-1 resize-none rounded-[24px] border-0 bg-slate-2 px-4 py-3 text-[16px] leading-[1.4] text-chalk lg:text-[15px] outline-none focus-visible:outline-2 focus-visible:outline-ember"
            data-testid="voice-text"
          />
          {v.canListen ? (
            <button
              type="button"
              onClick={v.toggle}
              aria-pressed={v.mode === 'talk' || v.mode === 'chat'}
              aria-label={micAction(v)}
              title={micAction(v)}
              className="grid h-12 w-12 shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-ember text-ember-ink active:bg-ember-deep"
              data-testid="speak"
            >
              {v.mode === 'talk' ? <Wave ink /> : v.mode === 'wake' || v.mode === 'chat' ? <CloseIcon /> : <MicIcon />}
            </button>
          ) : kt.available ? (
            <button
              type="button"
              onClick={kt.on ? kt.stop : kt.start}
              aria-pressed={kt.on}
              aria-label={kt.on ? 'Stop talking' : 'Talk with the keyboard mic'}
              title={kt.on ? 'Stop talking' : 'Talk with the keyboard mic'}
              className="grid h-12 w-12 shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-ember text-ember-ink active:bg-ember-deep"
              data-testid="talk-mic"
            >
              {kt.on ? <Wave ink /> : <MicIcon />}
            </button>
          ) : null}
          {busy ? (
            <button
              type="button"
              onClick={s.stop}
              aria-label="Stop the answer"
              className={`grid h-12 w-12 shrink-0 cursor-pointer place-items-center rounded-full border-0 ${s.draft.trim() ? 'bg-slate-2 text-chalk' : 'bg-chalk text-coal'}`}
              data-testid="voice-stop"
            >
              <StopIcon />
            </button>
          ) : null}
          {canJot ? (
            <button
              type="button"
              onClick={jot}
              onMouseDown={kt.on ? (e) => e.preventDefault() : undefined}
              aria-label="Jot: keep it without asking Claude"
              title="Jot: keep it without asking Claude (Ctrl+J)"
              aria-keyshortcuts="Control+J Meta+J"
              className="h-12 shrink-0 cursor-pointer rounded-full border-0 bg-slate-2 px-4 text-[15px] text-chalk"
              data-testid="voice-jot"
            >
              Jot
            </button>
          ) : null}
          {busy && !s.draft.trim() && !shown.length ? null : (
            <button
              type="submit"
              onMouseDown={kt.on ? (e) => e.preventDefault() : undefined}
              aria-label={busy ? 'Send and cut in' : 'Send'}
              disabled={(!s.draft.trim() && !shown.length) || !s.online}
              className={`grid h-12 w-12 shrink-0 cursor-pointer place-items-center rounded-full border-0 disabled:cursor-default disabled:bg-slate-2 disabled:text-ash ${micShown ? 'bg-chalk text-coal' : 'bg-ember text-ember-ink'}`}
              data-testid="voice-send"
            >
              <SendIcon />
            </button>
          )}
        </div>
        <div className="flex min-h-5 flex-wrap items-baseline justify-between gap-x-4 text-[12px] text-ash">
          <span>
            {s.answeredBy ? (
              <>
                Last answer: <span className="whitespace-nowrap">{s.answeredBy}.</span>
              </>
            ) : null}
            {s.online && !s.canAct ? `${s.answeredBy ? ' ' : ''}This view cannot run commands: talk only.` : ''}
          </span>
          {s.online && !empty && !ideas ? (
            <button
              type="button"
              onClick={() => setIdeas(true)}
              className="cursor-pointer border-0 bg-transparent p-0 text-[12px] text-chalk underline underline-offset-4"
            >
              Ideas
            </button>
          ) : null}
        </div>
      </form>
    </div>
  );
}
