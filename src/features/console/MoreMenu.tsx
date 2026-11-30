import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useActiveRoutines } from '@/features/morning/queries';
import { useGoals } from '@/features/editors/queries';
import { plural } from './bits';
import { CLEAR_CHAT_QUESTION } from './talkText';
import { MoreIcon } from './ui/icons';
import './console.css';

/** "Archived 10 routines, parked 8 goals." */
export function freshStartDone(r: { routines: number; goals: number }): string {
  return `Archived ${plural(r.routines, 'routine')}, parked ${plural(r.goals, 'goal')}.`;
}

/**
 * The more menu beside the talk pill: other places, and "Start fresh", which archives every routine
 * and parks every active goal so new ones can be set by talking. Two steps, inline: the page sandbox
 * blocks the browser's own dialogs. "Clear chat" starts the talk empty again, in two steps too.
 */
export function MoreMenu({
  freshStart,
  onFresh,
  clearTalk,
  onCleared,
  buttonClass = 'rounded-full',
}: {
  freshStart?: () => Promise<{ routines: number; goals: number }>;
  onFresh(result: { routines: number; goals: number }): void;
  /** Clear chat; absent when there is no talk to clear. */
  clearTalk?: () => Promise<void>;
  onCleared?(): void;
  /** The shape of the "..." button (a radius class); a round pill on Home. */
  buttonClass?: string;
}) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirmState] = useState<false | 'fresh' | 'clear'>(false);
  const setConfirm = (next: boolean | 'clear') => setConfirmState(next === true ? 'fresh' : next);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string>();
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const routines = useActiveRoutines();
  const goals = useGoals();
  const activeGoals = (goals ?? []).filter((g) => g.status === 'active').length;
  const routineCount = routines?.length ?? 0;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) close(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Consumed here, so the session's Esc (stop the answer) leaves it alone.
      e.preventDefault();
      close(true);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  // Focus goes to the first item when the menu (or its confirm step) opens.
  useEffect(() => {
    if (open) panel.current?.querySelector<HTMLElement>('a, button')?.focus();
  }, [open, confirm]);

  /** `refocus`: hand focus back to the menu button (Esc, a choice); a click elsewhere keeps its own focus. */
  function close(refocus = true) {
    setOpen(false);
    setConfirm(false);
    setError(undefined);
    if (refocus) button.current?.focus();
  }

  async function run() {
    if (!freshStart) return;
    setWorking(true);
    setError(undefined);
    try {
      const result = await freshStart();
      close();
      onFresh(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nothing was cleared. Try again.');
    } finally {
      setWorking(false);
    }
  }

  async function runClear() {
    if (!clearTalk) return;
    setWorking(true);
    setError(undefined);
    try {
      await clearTalk();
      close();
      onCleared?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The talk was not cleared. Try again.');
    } finally {
      setWorking(false);
    }
  }

  const item = 'flex min-h-11 w-full cursor-pointer items-center rounded-chip border-0 bg-transparent px-3 text-left text-chalk no-underline hover:bg-slate';

  return (
    <div ref={box} className="relative shrink-0">
      <button
        ref={button}
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label="More"
        className={`grid h-12 w-12 cursor-pointer place-items-center border-0 bg-slate-2 text-chalk ${buttonClass}`}
        data-testid="more-menu"
      >
        <MoreIcon />
      </button>
      {open ? (
        <div
          ref={panel}
          className="hs-menu absolute top-14 right-0 z-40 flex w-[300px] max-w-[calc(100vw-24px)] flex-col gap-0.5 raised rounded-inner bg-slate-2 p-2 text-[15px]"
          data-testid="more-panel"
        >
          {confirm === 'clear' ? (
            <div className="flex flex-col gap-3 p-2" data-testid="clear-chat-panel">
              <span className="font-display text-[17px] font-semibold">Clear chat?</span>
              <p className="m-0 text-ash-2">{CLEAR_CHAT_QUESTION}</p>
              {error ? <p className="m-0 rounded-chip bg-slate px-2 py-1 text-[13px] text-bad">{error}</p> : null}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void runClear()}
                  disabled={working}
                  className="h-11 cursor-pointer rounded-full border-0 bg-chalk px-4 font-medium text-coal disabled:opacity-60"
                  data-testid="clear-chat-confirm"
                >
                  {working ? 'Clearing' : 'Clear chat'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirm(false)}
                  disabled={working}
                  className="h-11 cursor-pointer rounded-full border-0 bg-slate px-4 text-chalk"
                >
                  Keep it
                </button>
              </div>
            </div>
          ) : confirm ? (
            <div className="flex flex-col gap-3 p-2" data-testid="fresh-start-panel">
              <span className="font-display text-[17px] font-semibold">Start fresh?</span>
              <p className="m-0 text-ash">
                This archives <span className="text-chalk">{plural(routineCount, 'routine')}</span> and parks{' '}
                <span className="text-chalk">{plural(activeGoals, 'goal')}</span>. Your logs, letters, stats and the talk stay. Then you set new ones with
                Claude.
              </p>
              {error ? <p className="m-0 text-[13px] text-bad">{error}</p> : null}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void run()}
                  disabled={working}
                  className="h-11 cursor-pointer rounded-full border-0 bg-chalk px-4 font-medium text-coal disabled:opacity-60"
                  data-testid="fresh-start-confirm"
                >
                  {working ? 'Clearing' : 'Start fresh'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirm(false)}
                  disabled={working}
                  className="h-11 cursor-pointer rounded-full border-0 bg-slate px-4 text-chalk"
                >
                  Keep them
                </button>
              </div>
            </div>
          ) : (
            <>
              <Link to="/morning" className={item} onClick={() => close(false)}>
                Read the morning letter
              </Link>
              <Link to="/now" className={item} onClick={() => close(false)}>
                See the whole day
              </Link>
              <Link to="/web" className={item} onClick={() => close(false)}>
                Open the mind web
              </Link>
              {clearTalk ? (
                <>
                  <div className="my-1 h-px bg-line" aria-hidden="true" />
                  <button type="button" className={item} onClick={() => setConfirm('clear')} data-testid="clear-chat">
                    <span className="flex flex-col py-1">
                      <span>Clear chat</span>
                      <span className="text-[13px] text-ash-2">Start the talk empty; the words stay in today's notes</span>
                    </span>
                  </button>
                </>
              ) : null}
              {freshStart ? (
                <>
                  <div className="my-1 h-px bg-line" aria-hidden="true" />
                  <button type="button" className={item} onClick={() => setConfirm(true)} data-testid="fresh-start">
                    <span className="flex flex-col py-1">
                      <span>Start fresh</span>
                      <span className="text-[13px] text-ash">
                        Clear {plural(routineCount, 'routine')} and {plural(activeGoals, 'goal')}, keep the history
                      </span>
                    </span>
                  </button>
                </>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
