/** Reads and writes for the daily checks: a few indexed reads per day, no model call. */
import { db } from '@/data/db';
import { dayLogRepo, profileRepo, routineLogRepo, routineRepo } from '@/data/repo';
import type { DayLog, Routine } from '@/data/types';
import { DEFAULT_ROLLOVER_HOUR, addDays } from '@/lib/dates';
import { promisesIn } from '@/lib/game/quests';
import { TALK_NOTE_TITLE, parseTalkAll } from '@/lib/prompt/talk';
import { dailyChecks, suppSlot, type Check, type CheckFacts } from './checks';
import { sleepFill } from './sleep';

/** The live supplement routine for a slot, when there is exactly one; else undefined. */
export function suppRoutine(routines: readonly Routine[], slot: 'am' | 'pm'): Routine | undefined {
  const hits = routines.filter((r) => !r.archived && suppSlot(r) === slot);
  return hits.length === 1 ? hits[0] : undefined;
}

function isTalk(n: { kind: string; text: string }): boolean {
  return n.kind === 'rant' && n.text.startsWith(TALK_NOTE_TITLE);
}

/** What the stored rows say about one day. */
export async function readFacts(date: string): Promise<CheckFacts> {
  const next = addDays(date, 1);
  const [log, tomorrow, photos, meals, notes, routines, routineLogs] = await Promise.all([
    dayLogRepo.get(date),
    dayLogRepo.get(next),
    db.photos.where('date').equals(date).count(),
    db.meals.where('date').equals(date).count(),
    db.notes.where('date').equals(date).toArray(),
    routineRepo.listActive(),
    routineLogRepo.forDate(date),
  ]);
  const doneOf = (r: Routine | undefined) => (r ? routineLogs.some((l) => l.routineId === r.id && l.done) : undefined);
  const talk = notes.find(isTalk);
  return {
    weightKg: log?.weightKg,
    sleepHours: log?.sleepHours,
    bedAt: log?.bedAt,
    wakeAt: log?.wakeAt,
    screenMin: log?.screenMin,
    photos,
    meals,
    talked: !!talk && parseTalkAll(talk.text).some((t) => t.who === 'you'),
    planned: (tomorrow?.plan?.length ?? 0) > 0 || promisesIn(tomorrow?.quests ?? []).length > 0,
    ticked: log?.checks,
    routines: { am: doneOf(suppRoutine(routines, 'am')), pm: doneOf(suppRoutine(routines, 'pm')) },
  };
}

export async function rolloverHour(): Promise<number> {
  return (await profileRepo.get())?.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
}

/** The checks of one game day as of `now`. */
export async function readChecks(date: string, now: Date, rollover?: number): Promise<Check[]> {
  const [facts, hour] = await Promise.all([readFacts(date), rollover === undefined ? rolloverHour() : Promise.resolve(rollover)]);
  return dailyChecks(date, now, hour, facts);
}

/**
 * Tick or untick a supplement slot. With a supplement routine for that slot the routine's log is
 * written (as the Today tile does); otherwise the day log's own flag. Unticking clears both.
 */
export async function setSupplement(date: string, slot: 'am' | 'pm', done: boolean): Promise<'routine' | 'day'> {
  const routine = suppRoutine(await routineRepo.listActive(), slot);
  const key = slot === 'am' ? 'suppAm' : 'suppPm';
  if (routine) await routineLogRepo.set(routine.id, date, done);
  if (!routine || !done) {
    await db.transaction('rw', db.dayLogs, async () => {
      const cur = await dayLogRepo.ensure(date);
      if (!routine || cur.checks?.[key] !== undefined) {
        const checks: NonNullable<DayLog['checks']> = { ...cur.checks, [key]: done };
        await dayLogRepo.update(date, { checks });
      }
    });
  }
  return routine ? 'routine' : 'day';
}

export const WEIGHT_MIN = 20;
export const WEIGHT_MAX = 300;

/** A weight he typed on the tile, in kg; refused out of range. His own number, so Health never writes over it. */
export async function setWeight(date: string, kg: number): Promise<boolean> {
  if (!Number.isFinite(kg) || kg < WEIGHT_MIN || kg > WEIGHT_MAX) return false;
  await dayLogRepo.update(date, { weightKg: Math.round(kg * 10) / 10 });
  return true;
}

/**
 * Bed and/or wake time ('HH:MM', already parsed) for the night that ended on `date`'s morning. Sleep hours
 * are filled from the two when no number is stored or the stored one came from the old times. Returns
 * the hours filled, if any.
 */
export async function setSleepTimes(date: string, times: { bed?: string; wake?: string }): Promise<{ sleepHours?: number }> {
  return db.transaction('rw', db.dayLogs, async () => {
    const cur = await dayLogRepo.ensure(date);
    const after = { bed: times.bed ?? cur.bedAt, wake: times.wake ?? cur.wakeAt };
    const fill = sleepFill(cur.sleepHours, { bed: cur.bedAt, wake: cur.wakeAt }, after);
    const changes: Partial<DayLog> = {};
    if (times.bed) changes.bedAt = times.bed;
    if (times.wake) changes.wakeAt = times.wake;
    if (fill !== undefined) changes.sleepHours = fill;
    await dayLogRepo.update(date, changes);
    return { sleepHours: fill };
  });
}
