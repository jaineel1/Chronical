/**
 * The reads behind the weekly review: indexed reads over two weeks, no model call, no React. Other
 * features' tables are read through `db`, read only. The screen, the look and the digest all go through
 * `readWeek`.
 */
import { db } from '@/data/db';
import { trackerKey } from '@/data/trackerRepo';
import { routineRepo } from '@/data/repo';
import type { Tracker } from '@/data/types';
import { readFacts } from '@/features/coach/read';
import type { CheckFacts } from '@/features/coach/checks';
import { INSTAGRAM } from '@/features/coach/phone';
import { DEFAULT_ROLLOVER_HOUR, addDays, todayKey } from '@/lib/dates';
import { buildWeek, lastFullWeek, type WeekInput, type WeekReview } from './build';

/** Minutes per unit of a study tracker; undefined when the unit is not a time. */
export function studyFactor(unit: string | undefined): number | undefined {
  const u = (unit ?? '').trim().toLowerCase();
  if (/^(min|mins|minute|minutes|m)$/.test(u)) return 1;
  if (/^(h|hr|hrs|hour|hours)$/.test(u)) return 60;
  return undefined;
}

/** A tracker that counts study time: its name says study or studied, its unit is a time. */
export function isStudyTracker(t: Pick<Tracker, 'name' | 'unit' | 'archivedAt'>): boolean {
  return !t.archivedAt && /\bstud(y|ied|ying)\b/i.test(t.name) && studyFactor(t.unit) !== undefined;
}

/** Everything the review of the week starting `start` needs, or undefined when there is no game. */
export async function readWeekInput(start: string, now: Date = new Date()): Promise<WeekInput | undefined> {
  const profile = await db.profile.get('me');
  if (!profile) return undefined;
  const rolloverHour = profile.settings?.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const today = todayKey(rolloverHour, now);
  const end = addDays(start, 6);
  const last = end <= today ? end : today;
  const prev = addDays(start, -7);

  const [routines, routineLogs, logs, meals, spends, trackers] = await Promise.all([
    routineRepo.listActive(),
    db.routineLogs.where('date').between(addDays(start, -1), end, true, true).toArray(),
    db.dayLogs.where('date').between(prev, end, true, true).toArray(),
    db.meals.where('date').between(start, end, true, true).toArray(),
    db.spends.where('date').between(start, end, true, true).toArray(),
    db.trackers.toArray(),
  ]);

  const facts: Record<string, CheckFacts> = {};
  // Days before the game began are not counted.
  const began = profile.startedAt ? todayKey(rolloverHour, new Date(profile.startedAt)) : start;
  if (start <= today) {
    const days: string[] = [];
    for (let d = began > start ? began : start; d <= last; d = addDays(d, 1)) days.push(d);
    const all = await Promise.all(days.map((d) => readFacts(d)));
    days.forEach((d, k) => (facts[d] = all[k]!));
  }

  const insta = trackers.find((t) => !t.archivedAt && trackerKey(t.name) === trackerKey(INSTAGRAM));
  const instagram = insta ? await db.trackerEntries.where('[trackerId+date]').between([insta.id, prev], [insta.id, end], true, true).toArray() : [];
  const study: { date: string; minutes: number }[] = [];
  for (const t of trackers.filter(isStudyTracker)) {
    const f = studyFactor(t.unit)!;
    const rows = await db.trackerEntries.where('[trackerId+date]').between([t.id, start], [t.id, end], true, true).toArray();
    for (const e of rows) if (Number.isFinite(e.value) && e.value > 0) study.push({ date: e.date, minutes: e.value * f });
  }

  return {
    start,
    today,
    now,
    rolloverHour,
    money: !profile.settings?.excludeMoney,
    facts,
    routines,
    routineLogs,
    logs,
    instagram: instagram.map((e) => ({ date: e.date, value: e.value })),
    meals,
    proteinTarget: profile.settings?.targets?.proteinG,
    study,
    spends,
  };
}

/** The review of the week starting `start` (default: the last full week), or undefined when there is no game. */
export async function readWeek(start?: string, now: Date = new Date()): Promise<WeekReview | undefined> {
  const profile = await db.profile.get('me');
  if (!profile) return undefined;
  const today = todayKey(profile.settings?.rolloverHour ?? DEFAULT_ROLLOVER_HOUR, now);
  const input = await readWeekInput(start ?? lastFullWeek(today), now);
  return input ? buildWeek(input) : undefined;
}
