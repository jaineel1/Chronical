/** Live reads for the Daily check tile. */
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/data/db';
import { DEFAULT_ROLLOVER_HOUR, addDays, todayKey } from '@/lib/dates';
import type { Check } from './checks';
import { readChecks } from './read';

/** Today's checks, read again when any row they read changes and when the minute moves on. */
export function useDailyChecks(date: string, now: Date): Check[] | undefined {
  const minute = Math.floor(now.getTime() / 60_000);
  return useLiveQuery(() => readChecks(date, new Date(minute * 60_000)), [date, minute]);
}

/**
 * What yesterday still lacks, by name ("weight", "night supplements"): a day that passed can still be
 * filled in. Empty before the game's first day, so a new game is not told it missed anything.
 */
export function useYesterdayMissed(date: string, now: Date): string[] | undefined {
  const minute = Math.floor(now.getTime() / 60_000);
  return useLiveQuery(async () => {
    const profile = await db.profile.get('me');
    const rollover = profile?.settings?.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
    const began = profile?.startedAt ? todayKey(rollover, new Date(profile.startedAt)) : '';
    const yesterday = addDays(date, -1);
    if (!began || began > yesterday) return [];
    return (await readChecks(yesterday, new Date(minute * 60_000), rollover)).filter((c) => c.state === 'missed').map((c) => c.label.toLowerCase());
  }, [date, minute]);
}
