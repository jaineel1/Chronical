import { formatElapsed } from './orbState';
import type { VoiceSession } from './sessionContext';
import type { Voice } from './useVoice';

/** The end of an answer being written, so the newest words fit in one line. */
export function tail(text: string, max = 64): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(-max);
  const space = cut.indexOf(' ');
  return `...${space >= 0 && space < 16 ? cut.slice(space + 1) : cut}`;
}

/** The words in the talk pill: what Claude is doing, or the invitation. */
export function pillText(s: VoiceSession): string {
  if (s.mood === 'listening') return s.voice.heard ? tail(s.voice.heard) : 'Listening';
  if (s.writing) return tail(s.writing);
  if (s.mood === 'idle' && s.pending.length) return `${s.pending.length} ${s.pending.length === 1 ? 'change waits' : 'changes wait'} for your yes`;
  if (s.mood === 'idle' && s.toFile) return toFileText(s.toFile);
  if (s.mood === 'idle' || !s.online) return 'Ask Claude';
  return statusOf(s);
}

/** Shown in the talk under a jotted line: Claude did not say it, so it is not a Claude turn. */
export const JOT_NOTICE = 'Kept. Claude files it next time you talk.';

/** "3 to file": lines jotted and not filed yet. */
export function toFileText(n: number): string {
  return `${n} to file`;
}

/** An answer or tonight's letter is being written. */
export function isBusy(s: VoiceSession): boolean {
  return s.busy ?? (s.writing !== null || s.night !== null);
}

/** What Claude is doing, in a few words. */
export function statusOf(s: VoiceSession, elapsed = 0): string {
  switch (s.mood) {
    case 'listening':
      return s.voice.live ? 'Listening' : 'Opening the microphone';
    case 'armed':
      return 'Say "Hey Claude"';
    case 'thinking':
      if (s.night !== null)
        return s.night > 0 ? `Writing tonight's letter, ${s.night.toLocaleString('en-IN')} characters` : "Reading the day for tonight's letter";
      if (s.writing) return 'Answering';
      return elapsed >= 1 ? `Thinking, ${formatElapsed(elapsed)}` : 'Thinking';
    case 'speaking':
      return 'Speaking';
    default:
      return !s.ready ? 'Waking up' : s.online ? 'Ready' : 'Claude is not on this page';
  }
}

/** What a press on the main microphone control will do, in the words of its label. */
export function micAction(v: Voice): string {
  switch (v.mode) {
    case 'talk':
      return 'Send what I said';
    case 'chat':
      return 'End the conversation';
    case 'wake':
      return 'Stop listening';
    default:
      return v.handsFree ? 'Start a conversation' : 'Speak to Claude';
  }
}

/** While it speaks in a conversation: how to cut in. */
export const CUT_IN_HINT = 'Say stop to cut in';

/** The line under the stage at the start of a conversation. */
export function chatHint(v: Voice): string {
  return v.answersSpoken
    ? 'Talk as you would to a person. A pause sends it, and Claude answers aloud. Say goodbye to end.'
    : 'Talk as you would to a person. A pause sends it, and the answers show here. Say goodbye to end.';
}

/** Whether the device's own voice works here, in plain words (the settings show it). */
export function deviceVoiceText(v: Voice): string {
  const d = v.device;
  if (!d.available) return 'This browser has no voice of its own, so answers in a conversation are shown, not spoken.';
  if (d.works === false) return 'The device voice did not start in this page, so answers in a conversation are shown, not spoken.';
  if (d.works === null) return 'The device voice is checked the first time you press or tap anything here.';
  return 'The device voice works in this page: answers in a conversation are spoken.';
}

/** The "Hey Claude" helper line. */
export function wakeHelp(v: Voice): string {
  return v.answersSpoken
    ? 'Listening for "Hey Claude". Answers are spoken in the device\'s voice.'
    : 'Listening for "Hey Claude". Answers are shown, not spoken, while the microphone is open.';
}

/** The second step of Clear chat. */
export const CLEAR_CHAT_QUESTION = "Clear this talk? Claude starts fresh. What was logged stays, and the words stay in today's notes.";
