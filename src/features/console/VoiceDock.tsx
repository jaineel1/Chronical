import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { useIsDesktop } from '@/features/campfire/parts';
import { CUT_IN_HINT, isBusy, statusOf, tail } from './talkText';
import { Orb } from './Orb';
import { ORB_PX } from './orbState';
import { useVoiceSession, type VoiceSession } from './sessionContext';
import { TALK_PANEL_ID, dockDrawsTalk, dockShown } from './VoiceDockRules';
import './console.css';

const VoiceDockPanel = lazy(() => import('./VoiceDockPanel').then((m) => ({ default: m.VoiceDockPanel })));

/** How long an answer stays in the dock after it arrived. */
const LINGER_MS = 20_000;

/** The pill's words while the panel is closed: what Claude hears, does or just said. '' at rest. */
function dockText(s: VoiceSession, fresh: boolean): string {
  const last = [...s.turns].reverse().find((t) => t.who === 'gm');
  return s.mood === 'listening'
    ? s.voice.heard || 'Listening'
    : s.mood === 'armed'
      ? 'Say "Hey Claude"'
      : s.mood === 'speaking' && s.voice.mode !== 'off' && !s.writing
        ? `Speaking. ${CUT_IN_HINT}.`
        : s.writing
          ? s.writing
          : isBusy(s)
            ? statusOf(s)
            : s.error && s.mood === 'idle'
              ? s.error
              : s.pending.length
                ? `${s.pending.length} ${s.pending.length === 1 ? 'change waits' : 'changes wait'} for your yes`
                : fresh && last
                  ? last.text
                  : '';
}

/**
 * Claude on every screen where the conversation is not already on screen (all but Home on a wide
 * screen, and the onboarding): a floating orb above the navigation (the phone's floating bar sits 12px
 * from the bottom; on a wide screen the rail is on the left, so the dock sits bottom right). A press
 * opens the conversation IN PLACE: a floating panel above the orb on a wide screen, the sheet on a
 * phone (on Home, the sheet Home's Ask bar opens). It stays open from screen to screen for the visit.
 * With the panel closed the pill widens with the last words while Claude listens, thinks or has just
 * answered; with it open the pill is hidden and the orb says so (`aria-expanded`).
 */
export function VoiceDock() {
  const s = useVoiceSession();
  const { pathname } = useLocation();
  const desktop = useIsDesktop();
  const orb = useRef<HTMLButtonElement>(null);
  const repliedAt = s?.repliedAt ?? null;
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (repliedAt === null) return;
    setFresh(true);
    const timer = window.setTimeout(() => setFresh(false), LINGER_MS);
    return () => window.clearTimeout(timer);
  }, [repliedAt]);

  if (!s || !dockShown(pathname, desktop)) return null;
  const open = !!s.talkOpen;
  const drawn = open && dockDrawsTalk(pathname, desktop);
  const text = open ? '' : dockText(s, fresh);
  const wide = !!text;

  function close() {
    s?.closeTalk?.();
    // Focus goes back to the orb (the sheet hands it back itself, to what opened it).
    if (desktop) orb.current?.focus();
  }

  function press() {
    // Inside the tap (iOS): the device's voice is unlocked for the answers to come.
    s?.voice.unlock();
    if (open && pathname !== '/') close();
    else s?.openTalk?.();
  }

  return (
    <>
      {drawn ? (
        <Suspense fallback={null}>
          <VoiceDockPanel session={s} desktop={desktop} onClose={close} />
        </Suspense>
      ) : null}
      <button
        ref={orb}
        type="button"
        onClick={press}
        aria-expanded={open}
        aria-controls={drawn && desktop ? TALK_PANEL_ID : undefined}
        aria-label={open ? 'Close the conversation with Claude' : wide ? `Claude: ${tail(text, 120)}. Open the conversation` : 'Talk to Claude'}
        className={`fixed right-3 bottom-[calc(env(safe-area-inset-bottom)+92px)] z-30 flex min-h-14 cursor-pointer items-center gap-3 rounded-full border-0 text-left text-chalk lg:right-6 lg:bottom-6 ${
          wide ? 'hs-menu left-3 py-2 pr-5 pl-2.5 lg:left-auto lg:w-[420px]' : 'w-14 justify-center p-0'
        } ${open ? 'bg-chalk' : 'bg-slate-2'}`}
        style={{ boxShadow: '0 0 0 1px rgba(0,0,0,0.25)' }}
        data-testid="voice-dock"
        data-open={open ? 'true' : undefined}
      >
        <Orb mood={s.mood} size={ORB_PX.dock} decorative />
        {wide ? (
          <span
            className={`line-clamp-2 min-w-0 flex-1 text-[15px] leading-snug ${s.error && s.mood === 'idle' ? 'text-bad' : ''}`}
            aria-live="polite"
            data-testid="dock-text"
          >
            {tail(text, 80)}
          </span>
        ) : null}
      </button>
    </>
  );
}
