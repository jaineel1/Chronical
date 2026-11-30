/**
 * Keyboard-mic talk: where the host gives the page no microphone (the Claude app on the iPhone), the
 * keyboard's own dictation key types what he says into the focused field. Talk mode turns that into a
 * conversation: the field is sent by itself after a pause, then cleared, and the mode stays on.
 *
 * Pure timing, no React: the composer feeds it input, composition and focus events, and gives it ways to
 * read the field, clear it, send a line and tell whether the device voice is speaking (its own words coming
 * back through dictation are dropped, never sent).
 */
import { ECHO_TAIL_MS } from '../wake';

/** Quiet in the field, after the last change, before the line is sent. */
export const TALK_PAUSE_MS = 1500;
/** Away from the field this long, talk mode ends (a tap on a button and back does not end it). */
export const TALK_BLUR_MS = 4000;
/** After the device voice stops, text arriving in the field is still its echo for this long. */
export const TALK_ECHO_TAIL_MS = ECHO_TAIL_MS;

export interface KeyboardTalkDeps {
  /** What is in the field now. */
  read(): string;
  /** Empty the field. */
  clear(): void;
  /** One line to send (trimmed, never empty). */
  send(line: string): void;
  /** The device voice is speaking now, or stopped less than `TALK_ECHO_TAIL_MS` ago. */
  echoing(): boolean;
  /** Talk mode went on or off. */
  onChange?(on: boolean): void;
}

export interface KeyboardTalk {
  readonly on: boolean;
  start(): void;
  stop(): void;
  /** The field changed (every input event). */
  input(value: string): void;
  compositionStart(): void;
  compositionEnd(): void;
  /** Forget the pause under way: the line was sent or jotted by hand. */
  settle(): void;
  focus(): void;
  blur(): void;
  /** Timers off, for unmounting. Does not call `onChange`. */
  dispose(): void;
}

export function createKeyboardTalk(deps: KeyboardTalkDeps): KeyboardTalk {
  let on = false;
  let composing = false;
  let pause: ReturnType<typeof setTimeout> | undefined;
  let away: ReturnType<typeof setTimeout> | undefined;

  const clearPause = () => {
    if (pause !== undefined) clearTimeout(pause);
    pause = undefined;
  };
  const clearAway = () => {
    if (away !== undefined) clearTimeout(away);
    away = undefined;
  };

  function fire() {
    pause = undefined;
    if (!on || composing) return;
    if (deps.echoing()) {
      if (deps.read()) deps.clear();
      return;
    }
    const line = deps.read().trim();
    if (!line) return;
    deps.clear();
    deps.send(line);
  }

  const talk: KeyboardTalk = {
    get on() {
      return on;
    },
    start() {
      clearAway();
      clearPause();
      composing = false;
      if (on) return;
      on = true;
      deps.onChange?.(true);
    },
    stop() {
      clearAway();
      clearPause();
      composing = false;
      if (!on) return;
      on = false;
      deps.onChange?.(false);
    },
    input(value: string) {
      if (!on) return;
      clearPause();
      if (deps.echoing()) {
        // The phone hearing its own voice: dropped, not sent.
        if (value) deps.clear();
        return;
      }
      if (composing || !value.trim()) return;
      pause = setTimeout(fire, TALK_PAUSE_MS);
    },
    compositionStart() {
      composing = true;
      clearPause();
    },
    compositionEnd() {
      composing = false;
      talk.input(deps.read());
    },
    settle() {
      clearPause();
    },
    focus() {
      clearAway();
    },
    blur() {
      if (!on) return;
      clearAway();
      away = setTimeout(() => talk.stop(), TALK_BLUR_MS);
    },
    dispose() {
      clearAway();
      clearPause();
      on = false;
    },
  };
  return talk;
}
