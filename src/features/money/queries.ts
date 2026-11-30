/** Live reads for the Money screen, and the remove-with-undo flow. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useProfile } from '@/data/hooks';
import { monthRange, spendRepo } from '@/data/spendRepo';
import type { Spend } from '@/data/types';
import { todayKey } from '@/lib/dates';

/** How long "Undo" stays after a line is removed. */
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

/** The lines of a month 'YYYY-MM', oldest first. */
export function useMonthSpends(month: string): Spend[] | undefined {
  return useLiveQuery(() => {
    const { from, to } = monthRange(month);
    return spendRepo.between(from, to);
  }, [month]);
}

/** Remove a line, and offer to put it back for a few seconds. */
export function useRemoveSpend(): { removed: Spend | null; remove(id: string): Promise<void>; undo(): Promise<void> } {
  const [removed, setRemoved] = useState<Spend | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const remove = useCallback(async (id: string) => {
    const row = await spendRepo.remove(id);
    if (!row) return;
    setRemoved(row);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setRemoved(null), UNDO_MS);
  }, []);
  const undo = useCallback(async () => {
    if (!removed) return;
    window.clearTimeout(timer.current);
    await spendRepo.restore(removed);
    setRemoved(null);
  }, [removed]);
  return { removed, remove, undo };
}
