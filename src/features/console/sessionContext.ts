import { createContext, useContext } from 'react';
import type { Pillar } from '@/data/types';
import type { SampleEffort } from '@/lib/claude/host';
import type { EffortMode, Pace, TalkTurn } from '@/lib/prompt/talk';
import type { Kept, PendingChange } from './commands';
import type { OrbMood } from './orbState';
import type { PreparedPhoto } from './photos';
import type { Voice } from './useVoice';

/** One thing the voice kept, tied to the line of the talk that caused it. */
export interface KeptItem extends Kept {
  id: number;
  /** Index, in the day's talk, of the player's line it came from. */
  turn: number;
}

/**
 * The voice session of the claude.ai build: one for the whole app, above the screens, so the open
 * microphone, the talk and the changes waiting for a yes all survive going from screen to screen.
 */
export interface VoiceSession {
  /** Today's day key. */
  date: string;
  /** The host has answered whether Claude is on this page. */
  ready: boolean;
  /** Claude is on this page. */
  online: boolean;
  /** This view lets Claude use the game's tools, not just talk. */
  canAct: boolean;
  voice: Voice;
  mood: OrbMood;
  /** The day's talk, oldest first. */
  turns: TalkTurn[];
  /** The answer being written: '' while Claude is still thinking, null when nothing is being asked. */
  writing: string | null;
  /** Characters of tonight's letter written so far; null when no letter is being written. */
  night: number | null;
  kept: KeptItem[];
  pending: PendingChange[];
  /** The pillar last asked for by voice; `nonce` changes each time so it can flash again. */
  focus: { pillar: Pillar; nonce: number } | null;
  error?: string;
  notice?: string;
  /** What answered last: a model id, or a tier. */
  answeredBy?: string;
  /** When the last answer arrived (epoch ms), for the dock that lingers on other screens. */
  repliedAt: number | null;
  /**
   * An answer or tonight's letter is being written. Sending a line now still works: it cuts the answer in
   * (what was written stays in the talk as a cut turn), or, during the letter, is held until the letter is in.
   */
  busy: boolean;
  /** A line said or typed while tonight's letter is written, sent when the letter is in; null when none. */
  held: string | null;
  /** 'auto' picks per line (`effortFor`): quick for something to log, deep for a plan or a hard question. */
  effortMode: EffortMode;
  setEffortMode(mode: EffortMode): void;
  /** The effort in use: the fixed mode, or in 'auto' the one the last line got ('medium' before any). */
  effort: SampleEffort;
  /** The pace in use: the fixed mode's, or in 'auto' the one the last line got. Optional for fakes in tests. */
  pace?: Pace;
  /**
   * The pace of the last answer when it was quick or steady and nothing is being written: "Think deeper"
   * shows under it. Null otherwise.
   */
  answerPace?: Pace | null;
  /** Send "Think that through properly." at the deep pace. */
  thinkDeeper?(): void;
  /** Old two-way control: sets `effortMode` to the given effort. Kept until the UI uses `setEffortMode`. */
  setEffort(effort: SampleEffort): void;
  /** What is in the text box. Words the microphone could not send end up here too, appended. */
  draft: string;
  setDraft(text: string): void;
  /**
   * Send a line. Never refused: it cuts in on an answer being written, like a chat. `byVoice`: it was
   * said in a hands-free or "Hey Claude" conversation, so auto thinking stays quick (`effortFor`).
   */
  ask(text: string, opts?: AskOptions): void;
  /**
   * Whether this view can send photos to Claude (`limits().images`), how many go with one line, and the
   * file types the host takes (for a file input's `accept`). `can` is false until the host has said so.
   */
  photos: PhotoCapability;
  /** Photos attached for the next line, typed or said (a hands-free conversation takes them too). */
  attached: PreparedPhoto[];
  /**
   * Prepare and attach files (picked, pasted or dropped). Files that are not images are skipped; more than
   * `photos.max` keeps the first ones and says so; a file the browser cannot decode is not attached.
   */
  attach(files: readonly Blob[] | FileList): Promise<void>;
  /** Take one attached photo off again. */
  detach(id: string): void;
  /** The answer being written was asked with photos: Claude is looking at them. */
  looking: boolean;
  /** Stop everything: the answer (what was written is kept, marked cut), the voice, and tonight's letter. */
  stop(): void;
  /** Apply one proposal. It leaves the list at once; if saving fails it goes back and `error` says why. */
  applyPending(id: string): Promise<void>;
  /** Apply every proposal, in order. Any that fail go back to the list and `error` names them. */
  applyAllPending(): Promise<void>;
  dropPending(id: string): void;
  dropAllPending(): void;
  /** Archive every routine and park every active goal, so new ones can be set by talking. History stays. */
  freshStart(): Promise<{ routines: number; goals: number }>;
  /**
   * Clear chat: stop the answer and the voice, and start the talk on screen and the turns sent to Claude
   * empty again, on every device. The words stay in today's notes; proposals waiting for a yes stay.
   */
  clearTalk(): Promise<void>;
  /** No routine and no active goal (read live): the home screen invites the setup talk. */
  needsSetup: boolean;
  /* Jot (optional, so fakes of the session in tests keep compiling). */
  /** Jotted lines Claude has not filed yet: today's after its last answer, and earlier days' until it answers today. */
  toFile?: number;
  /** Keep a line in today's talk without asking Claude (no model call). False when nothing was kept. */
  jot?(text: string): Promise<boolean>;
  /** Send "File what I jotted." as their line. */
  fileJots?(): void;
  /** The last line failed on a usage limit and can be kept as a jot instead. */
  canJotFailed?: boolean;
  keepAsJot?(): Promise<void>;
  /**
   * Today's lines that came in from the inbox (Siri, another chat), by their text: where each came from,
   * as shown beside "Jotted" ("from Siri"). Remembered on this device only.
   */
  jotFrom?: Record<string, string>;
  /* The floating conversation (optional, so fakes of the session in tests keep compiling). */
  /**
   * The conversation is open in place on the screen he is on: the floating panel on a wide screen, the
   * sheet on a phone. Kept for the visit while he moves between screens; never across a reload.
   */
  talkOpen?: boolean;
  /** Lines to start with that the screen that opened the talk asked for; undefined for the usual ones. */
  talkOpeners?: readonly string[];
  /**
   * Open the conversation where he is. On Home on a wide screen it is already on screen (the column), so
   * nothing changes. Opening never asks Claude and never opens a microphone.
   */
  openTalk?(opts?: { openers?: readonly string[] }): void;
  closeTalk?(): void;
}

export interface PhotoCapability {
  can: boolean;
  max: number;
  accept: string;
}

export interface AskOptions {
  /** Said in a hands-free or "Hey Claude" conversation. */
  byVoice?: boolean;
  /** Photos for this one line: they go with its call only, never with a later line. */
  images?: Blob[];
  /** Ids for `images`, in the same order (an attached photo's id, so its thumbnail shows); made when missing. */
  photoIds?: string[];
  /** Answer this line at this pace, whatever the Speed setting says ("Think deeper" asks for deep). */
  pace?: Pace;
}

export const VoiceSessionContext = createContext<VoiceSession | null>(null);

/** The session, or null in builds without Claude on the page. */
export function useVoiceSession(): VoiceSession | null {
  return useContext(VoiceSessionContext);
}
