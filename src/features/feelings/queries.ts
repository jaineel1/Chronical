/** Live reads and the one write flow (keep, then undo for a few seconds) for the Feelings screens. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useRef, useState } from 'react';
import { checkinRepo, type CheckinDraft } from '@/data/checkinRepo';
import { db } from '@/data/db';
import { useProfile } from '@/data/hooks';
import { pageRepo } from '@/data/pageRepo';
import type { Checkin, DayLog, Page } from '@/data/types';
import { todayKey } from '@/lib/dates';

/** The notebook page Claude keeps through `remember`. */
export const WHAT_HELPS_TITLE = 'What helps';
/** How long "Undo" stays after a check-in is kept. */
export const UNDO_MS = 8000;

/** Today's game day, moving on at the rollover while the screen is open. */
export function useToday(): string {
  const profile = useProfile();
  const rollover = profile?.settings.rolloverHour;
  const [today, setToday] = useState(() => todayKey(rollover));
  useEffect(() => {
    setToday(todayKey(rollover));
    const t = setInterval(() => setToday(todayKey(rollover)), 60_000);
    return () => clearInterval(t);
  }, [rollover]);
  return today;
}

export function useCheckins(from: string, to: string): Checkin[] | undefined {
  return useLiveQuery(() => checkinRepo.between(from, to), [from, to]);
}

export function useLatestCheckin(): Checkin | null | undefined {
  return useLiveQuery(async () => (await checkinRepo.latest()) ?? null, []);
}

/** Day logs from `from` to `to`, for the patterns. Read only. */
export function useDayLogs(from: string, to: string): DayLog[] | undefined {
  return useLiveQuery(() => db.dayLogs.where('date').between(from, to, true, true).toArray(), [from, to]);
}

/** The "What helps" page, when there is one and it is not put away; null when there is none. */
export function useWhatHelps(): Page | null | undefined {
  return useLiveQuery(async () => {
    const p = await pageRepo.byTitle(WHAT_HELPS_TITLE);
    return p && !p.archivedAt ? p : null;
  }, []);
}

/**
 * Keep a check-in, and offer to take it back for a few seconds. `kept` is the last one kept while
 * undo still holds; `undo` removes it.
 */
export function useKeepCheckin(): { kept: Checkin | null; error: string | null; keep(draft: CheckinDraft): Promise<boolean>; undo(): Promise<void> } {
  const [kept, setKept] = useState<Checkin | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const keep = useCallback(async (draft: CheckinDraft) => {
    setError(null);
    try {
      const row = await checkinRepo.add({ ...draft, by: 'you' });
      setKept(row);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setKept(null), UNDO_MS);
      return true;
    } catch {
      setError('That check-in was not kept. Try once more.');
      return false;
    }
  }, []);
  const undo = useCallback(async () => {
    if (!kept) return;
    window.clearTimeout(timer.current);
    await checkinRepo.remove(kept.id);
    setKept(null);
  }, [kept]);
  return { kept, error, keep, undo };
}
