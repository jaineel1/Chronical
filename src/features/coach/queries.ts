/** Live reads for the Daily check tile. */
import { useLiveQuery } from 'dexie-react-hooks';
import type { Check } from './checks';
import { readChecks } from './read';

/** Today's checks, read again when any row they read changes and when the minute moves on. */
export function useDailyChecks(date: string, now: Date): Check[] | undefined {
  const minute = Math.floor(now.getTime() / 60_000);
  return useLiveQuery(() => readChecks(date, new Date(minute * 60_000)), [date, minute]);
}
