import { useEffect } from 'react';
import Dexie from 'dexie';
import { useHostSaveState } from '@/data/hostSaveState';
import { getMcp } from '@/lib/claude/host';
import { lastPassStartedAt, passNow } from './loop';

/** Quiet time after the last change before a pass. */
export const SETTLE_MS = 5000;
/** At most one pass in this time, unless he presses Send now. */
export const MIN_GAP_MS = 60_000;

/** True when a Dexie change touched only the calendar links (our own bookkeeping): no pass for that. */
export function onlyLinks(parts: unknown): boolean {
  const keys = parts && typeof parts === 'object' ? Object.keys(parts) : [];
  return keys.length > 0 && keys.every((k) => /\/calendarLinks(\/|$)/.test(k));
}

/**
 * Mounted once above the screens (the claude.ai build only): keeps his calendar in step with the game
 * while the page is open. A pass runs once when the page opens (after the save's first read), and 5 s
 * after the game changes, at most once a minute; Send now on the screen runs one at once. Sending off,
 * or no connector capability: nothing runs. Renders nothing.
 */
export function CalendarMirror({ settleMs = SETTLE_MS, gapMs = MIN_GAP_MS }: { settleMs?: number; gapMs?: number } = {}) {
  const boot = useHostSaveState().boot;
  const ready = boot !== 'loading';

  useEffect(() => {
    if (!ready) return;
    let live = true;
    let timer: number | undefined;
    let mcp: Awaited<ReturnType<typeof getMcp>> = null;

    const fire = () => {
      if (!live || !mcp) return;
      void passNow(mcp, { byClick: false });
    };
    const schedule = (wait: number) => {
      window.clearTimeout(timer);
      const gap = lastPassStartedAt() ? lastPassStartedAt() + gapMs - Date.now() : 0;
      timer = window.setTimeout(fire, Math.max(wait, gap));
    };
    const onChange = (parts: unknown) => {
      if (onlyLinks(parts)) return;
      schedule(settleMs);
    };

    void getMcp().then((m) => {
      if (!live || !m) return;
      mcp = m;
      Dexie.on('storagemutated', onChange);
      schedule(0);
    });

    return () => {
      live = false;
      window.clearTimeout(timer);
      Dexie.on('storagemutated').unsubscribe(onChange);
    };
  }, [ready, settleMs, gapMs]);

  return null;
}
