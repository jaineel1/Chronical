import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { VoiceSession } from '../sessionContext';
import { jotFromSpeech } from '../wake';
import { TALK_ECHO_TAIL_MS, createKeyboardTalk } from './keyboardTalk';

/** The quiet line above the composer while talk mode is on. */
export const KEYBOARD_TALK_LINE = 'Tap the mic on your keyboard and talk. It sends when you stop.';

export interface KeyboardTalkControls {
  /** This view has no microphone of its own, so the mic button starts talk mode. */
  available: boolean;
  on: boolean;
  /** Call straight from the tap on the mic: it focuses the field and unlocks the device voice. */
  start(): void;
  stop(): void;
  /** Every change of the field. */
  input(value: string): void;
  /** The line was sent or jotted by hand: the pause under way is forgotten. */
  settle(): void;
  /** Put the keyboard back after a button in the composer was used. */
  refocus(): void;
  /** A tap anywhere in the talk while it speaks stops the speaking. */
  tap(): void;
  field: {
    onCompositionStart(): void;
    onCompositionEnd(): void;
    onFocus(): void;
    onBlur(): void;
  };
}

/**
 * Keyboard-mic talk for the composer (`keyboardTalk.ts` holds the timing). Only where the host gives no
 * dictation; where it does, `available` is false and nothing here runs.
 */
export function useKeyboardTalk({
  session: s,
  field,
  onSent,
}: {
  session: VoiceSession;
  field: RefObject<HTMLTextAreaElement | null>;
  onSent?(): void;
}): KeyboardTalkControls {
  const v = s.voice;
  const available = !v.canListen && s.online;
  const [on, setOn] = useState(false);
  const live = useRef({ s, onSent });
  live.current = { s, onSent };
  const draft = useRef(s.draft);
  draft.current = s.draft;
  const speaking = useRef(v.speaking);
  speaking.current = v.speaking;
  const echoUntil = useRef(0);
  const wasSpeaking = useRef(v.speaking);

  // The voice stopped: what dictation types in the next moment is still its echo.
  useEffect(() => {
    if (wasSpeaking.current && !v.speaking) echoUntil.current = Date.now() + TALK_ECHO_TAIL_MS;
    wasSpeaking.current = v.speaking;
  }, [v.speaking]);

  const talk = useMemo(
    () =>
      createKeyboardTalk({
        read: () => draft.current,
        clear: () => {
          draft.current = '';
          live.current.s.setDraft('');
        },
        send: (line) => {
          const cur = live.current.s;
          const photos = cur.attached ?? [];
          // "note: call the bank Friday" is kept as a jot, as it is when said to the microphone.
          const jotted = photos.length ? undefined : jotFromSpeech(line);
          if (jotted && cur.jot) void cur.jot(jotted);
          else cur.ask(line, { byVoice: true, ...(photos.length ? { images: photos.map((p) => p.blob), photoIds: photos.map((p) => p.id) } : {}) });
          live.current.onSent?.();
        },
        echoing: () => speaking.current || Date.now() < echoUntil.current,
        onChange: setOn,
      }),
    [],
  );

  useEffect(() => () => talk.dispose(), [talk]);
  // Claude left the page, or a microphone turned up: talk mode has nothing to do.
  useEffect(() => {
    if (!available) talk.stop();
  }, [available, talk]);

  return {
    available,
    on,
    start() {
      // Inside the tap, nothing awaited: iOS raises the keyboard only for a focus made in the tap itself.
      const el = field.current;
      if (el) {
        el.readOnly = false;
        el.focus({ preventScroll: true });
      }
      v.unlock();
      v.clearNote?.();
      talk.start();
    },
    stop: () => talk.stop(),
    input(value) {
      draft.current = value;
      talk.input(value);
    },
    settle: () => talk.settle(),
    refocus() {
      if (talk.on) field.current?.focus();
    },
    tap() {
      if (talk.on && speaking.current) v.hush();
    },
    field: {
      onCompositionStart: () => talk.compositionStart(),
      onCompositionEnd: () => talk.compositionEnd(),
      onFocus: () => talk.focus(),
      onBlur: () => talk.blur(),
    },
  };
}
