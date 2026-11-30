/** The routines the Today card lists for a day. Pure. */
import type { RoutineWithLog } from '@/data/hooks';
import { existedOn } from '@/lib/game/daily';

export interface DayRoutine {
  id: string;
  name: string;
  weight: number;
  done: boolean;
}

/**
 * Today and days ahead: the routines scheduled that day. A day behind: as they ended, so the ones scheduled
 * that day (that already existed) and any other that was done; a routine made later is not a miss.
 */
export function dayRoutines(rows: readonly RoutineWithLog[], date: string, today: string, rollover: number): DayRoutine[] {
  return rows
    .filter((r) => (date >= today ? r.scheduledToday : r.log?.done === true || (r.scheduledToday && existedOn(r.routine, date, rollover))))
    .map((r) => ({ id: r.routine.id, name: r.routine.name, weight: r.routine.weight, done: r.log?.done === true }));
}
