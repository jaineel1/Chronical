import { useEffect, useRef, type KeyboardEvent } from 'react';
import { useProfile } from '@/data/hooks';
import { useNow } from '@/features/campfire/parts';
import { DEFAULT_ROLLOVER_HOUR } from '@/lib/dates';
import { Conversation } from './Conversation';
import type { VoiceSession } from './sessionContext';
import { isBusy } from './talkText';
import { Sheet } from './ui/Sheet';
import { SETUP_OPENERS } from './ui/TodayTile';
import { useStarters } from './ui/useStarters';
import { TALK_PANEL_ID } from './VoiceDockRules';

const TITLE = 'Conversation with Claude';

/** The lines to start with: what the screen asked for, the setup lines, or the day's starters. */
function useOpeners(s: VoiceSession): readonly string[] {
  const profile = useProfile();
  const now = useNow(60_000);
  const rollover = profile?.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const starters = useStarters({ date: s.date, now, rollover, jots: s.toFile ?? 0 });
  return s.talkOpeners ?? (s.needsSetup ? SETUP_OPENERS : starters);
}

/** The composer's text box, where Esc stops an answer being written rather than closing the panel. */
function isComposer(t: EventTarget | null): boolean {
  return t instanceof HTMLTextAreaElement && t.dataset.testid === 'voice-text';
}

/**
 * The conversation in place on a screen that is not Home: the same `Conversation`, bound to the one
 * session. Wide screens: a floating, non-modal panel above the orb, so the screen behind stays usable
 * and keeps updating as Claude writes. Phones: the sheet Home uses.
 */
export function VoiceDockPanel({ session: s, desktop, onClose }: { session: VoiceSession; desktop: boolean; onClose(): void }) {
  const profile = useProfile();
  const openers = useOpeners(s);
  const box = useRef<HTMLDivElement>(null);
  const name = profile?.displayName.trim() ?? '';
  const now = useNow(15_000);

  const live = useRef({ s, onClose });
  live.current = { s, onClose };

  // Focus moves into the panel when it opens (the sheet does this itself).
  useEffect(() => {
    if (desktop) box.current?.focus();
  }, [desktop]);

  // Send turns disabled once the line has gone, and the browser drops focus to the page itself. An Esc
  // there still belongs to the panel (unless an answer is being written: then it stops the answer).
  useEffect(() => {
    if (!desktop) return;
    const onWin = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.target !== document.body) return;
      if (isBusy(live.current.s)) return;
      e.preventDefault();
      live.current.onClose();
    };
    window.addEventListener('keydown', onWin);
    return () => window.removeEventListener('keydown', onWin);
  }, [desktop]);

  if (!desktop) {
    return (
      <Sheet title={TITLE} onClose={onClose} bare wide testId="talk-sheet">
        <Conversation session={s} layout="sheet" name={name} now={now} onClose={onClose} openers={openers} setup={s.needsSetup} />
      </Sheet>
    );
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    // In the text box while an answer is written, Esc stops the answer (the session's own Esc); the next one closes.
    if (isBusy(s) && isComposer(e.target)) return;
    // This Esc only: the host's voice listens for Escape too, and every other key is left alone.
    e.preventDefault();
    onClose();
  }

  return (
    <div
      ref={box}
      id={TALK_PANEL_ID}
      role="dialog"
      aria-modal="false"
      aria-label={TITLE}
      tabIndex={-1}
      onKeyDown={onKey}
      className="hs-menu fixed right-6 bottom-[92px] z-40 flex h-[min(620px,calc(100dvh-116px))] w-[400px] max-w-[calc(100vw-152px)] flex-col rounded-tile outline-none"
      style={{ boxShadow: '0 0 0 1px rgba(0,0,0,0.25)', transformOrigin: 'bottom right' }}
      data-testid="talk-panel"
    >
      {/* Chips that open a screen leave the panel open: it travels with him. */}
      <Conversation session={s} layout="column" name={name} now={now} onClose={onClose} onNavigate={() => undefined} openers={openers} setup={s.needsSetup} />
    </div>
  );
}
