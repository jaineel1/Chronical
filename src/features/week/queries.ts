/** The Week screen's live read. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useProfile } from '@/data/hooks';
import { useNow } from '@/features/campfire/parts';
import { DEFAULT_ROLLOVER_HOUR, todayKey } from '@/lib/dates';
import { buildWeek, type WeekReview } from './build';
import { readWeekInput } from './read';

/** Today's game day, kept current each minute. */
export function useWeekToday(): { today: string; now: Date } {
  const profile = useProfile();
  const now = useNow(60_000);
  return { today: todayKey(profile?.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR, now), now };
}

/** The review of the week starting `start`, live. Undefined while it loads or with no game. */
export function useWeek(start: string, now: Date): WeekReview | undefined {
  const minute = Math.floor(now.getTime() / 60_000);
  const input = useLiveQuery(() => readWeekInput(start, new Date(minute * 60_000)), [start, minute]);
  return input ? buildWeek(input) : undefined;
}
