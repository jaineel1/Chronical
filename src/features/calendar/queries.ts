/** Read-only reads of the calendar feature: what a pass mirrors, and the links the screen counts. */
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/data/db';
import type { CalendarLink, Profile } from '@/data/types';
import { DEFAULT_ROLLOVER_HOUR, addDays, todayKey } from '@/lib/dates';
import { DATED_DAYS, alertOf, whatOf, type MirrorInput } from './mirror';

/** Everything `wantedEvents` needs, read in a few indexed reads. */
export async function readMirrorInput(profile: Profile, now: Date): Promise<MirrorInput> {
  const rolloverHour = profile.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const today = todayKey(rolloverHour, now);
  const days = [today, addDays(today, 1)];
  const cal = profile.settings.calendar;
  const what = whatOf(cal);
  const [logs, dated, routines, routineLogs, timetable] = await Promise.all([
    what.plan ? db.dayLogs.where('date').anyOf(days).toArray() : Promise.resolve([]),
    what.dated ? db.dated.where('date').between(today, addDays(today, DATED_DAYS), true, true).toArray() : Promise.resolve([]),
    what.routines ? db.routines.toArray() : Promise.resolve([]),
    what.routines ? db.routineLogs.where('date').anyOf(days).toArray() : Promise.resolve([]),
    what.classes ? db.timetable.toArray() : Promise.resolve([]),
  ]);
  return {
    today,
    now,
    rolloverHour,
    what,
    alertMin: alertOf(cal),
    plans: logs.map((l) => ({ date: l.date, plan: l.plan })),
    dated,
    routines,
    routinesDone: new Set(routineLogs.filter((l) => l.done).map((l) => `${l.routineId}:${l.date}`)),
    timetable,
  };
}

/** Links of events still to come or of today, for the screen's count. */
export function useLinksFrom(date: string | undefined): CalendarLink[] | undefined {
  return useLiveQuery(async () => (date ? db.calendarLinks.where('date').aboveOrEqual(date).toArray() : []), [date]);
}
