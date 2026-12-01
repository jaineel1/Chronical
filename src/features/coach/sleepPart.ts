/** `log.bed` and `log.wake` for the coach part, and the sleep line of its context. */
import { db } from '@/data/db';
import type { PartRun } from '@/features/console/partTypes';
import { given, type Raw } from '@/features/console/raw';
import { addDays } from '@/lib/dates';
import { minutesInto } from './checks';
import { setSleepTimes } from './read';
import { averageClock, nightText, parseClock, sleepHoursFrom } from './sleep';

/** From this wall-clock minute of the game day on (and past midnight), a bed time said alone is tonight's. */
export const TONIGHT_FROM = 18 * 60;

/**
 * The game day a bed or wake time belongs to: the day whose morning ends that night. A wake time, or a bed
 * time given with one, is today's (last night). A bed time said alone from 18:00 on is tonight's: tomorrow.
 */
export function sleepDay(date: string, now: Date, bedOnly: boolean): string {
  return bedOnly && minutesInto(date, now) >= TONIGHT_FROM ? addDays(date, 1) : date;
}

function trimH(n: number): string {
  return String(Math.round(n * 10) / 10);
}

export async function runSleep(input: Raw, run: PartRun): Promise<void> {
  const hasBed = given(input.bed);
  const hasWake = given(input.wake);
  if (!hasBed && !hasWake) return;
  const bed = hasBed ? parseClock(input.bed, 'bed') : undefined;
  const wake = hasWake ? parseClock(input.wake, 'wake') : undefined;
  if (hasBed && !bed) run.problem(`bed is a clock time like "23:30" or "1am"; ${String(input.bed)} was not kept.`);
  if (hasWake && !wake) run.problem(`wake is a clock time like "07:10" or "7am"; ${String(input.wake)} was not kept.`);
  if (!bed && !wake) return;
  const day = sleepDay(run.date, run.now, !!bed && !wake);
  const { sleepHours } = await setSleepTimes(day, { bed, wake });
  const when = day === run.date ? 'last night' : 'tonight';
  const said = [bed ? `bed ${bed}` : '', wake ? `up ${wake}` : ''].filter(Boolean).join(', ');
  run.keep(`Sleep ${when}: ${said}${sleepHours !== undefined ? ` (${trimH(sleepHours)} h)` : ''}`);
}

/**
 * "Sleep: last night 23:40 to 07:10, 7.5 h. Last 7 days: bed 00:05 on average (5 nights), 6.9 h (6 nights)."
 * Undefined when the week holds no sleep at all.
 */
export async function sleepLine(date: string): Promise<string | undefined> {
  const logs = await db.dayLogs.where('date').between(addDays(date, -6), date, true, true).toArray();
  const today = logs.find((l) => l.date === date);
  const beds = logs.map((l) => l.bedAt).filter((b): b is string => !!b);
  const hours = logs.map((l) => l.sleepHours ?? sleepHoursFrom(l.bedAt, l.wakeAt)).filter((h): h is number => typeof h === 'number');
  if (!beds.length && !hours.length) return undefined;
  const lastHours = today?.sleepHours ?? sleepHoursFrom(today?.bedAt, today?.wakeAt);
  const last = [nightText(today?.bedAt, today?.wakeAt), lastHours !== undefined ? `${trimH(lastHours)} h` : ''].filter(Boolean).join(', ');
  const avg: string[] = [];
  const bedAvg = averageClock(beds);
  if (bedAvg) avg.push(`bed ${bedAvg} on average (${beds.length} ${beds.length === 1 ? 'night' : 'nights'})`);
  if (hours.length) avg.push(`${trimH(hours.reduce((a, b) => a + b, 0) / hours.length)} h (${hours.length} ${hours.length === 1 ? 'night' : 'nights'})`);
  return `Sleep: last night ${last || 'not given'}. Last 7 days: ${avg.join(', ')}.`;
}
