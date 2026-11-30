/** Reads and the one write of the Day screen. Everything else comes from the hooks Home already uses. */
import { dayLogRepo, routineLogRepo } from '@/data/repo';
import { useProfile } from '@/data/hooks';
import { rescoreNight } from '@/features/campfire/nightFlow';
import { useNow } from '@/features/campfire/parts';
import { DEFAULT_ROLLOVER_HOUR, todayKey } from '@/lib/dates';

/** Today's day key, kept current each minute. */
export function useDayToday(): { today: string; rollover: number } {
  const profile = useProfile();
  const rollover = profile?.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const now = useNow(60_000);
  return { today: todayKey(rollover, now), rollover };
}

/**
 * Tick a routine for a day: the same write as Home's Today sheet. A night that is already closed is
 * scored again, so the pillars follow the tick.
 */
export async function tickRoutine(routineId: string, date: string, done: boolean): Promise<void> {
  const closed = !!(await dayLogRepo.get(date))?.closedAt;
  await routineLogRepo.set(routineId, date, done);
  if (closed) await rescoreNight(date);
}
