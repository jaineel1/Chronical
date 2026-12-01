/**
 * The reads behind the briefing: a few indexed reads, no model call, no React. The tables of this round's
 * other features (`todos`, `studySubjects`) are read here through `db`, read only, so this folder imports
 * none of their files. The screen, the look and the digest all go through `readBriefData` + `buildBrief`.
 */
import { db } from '@/data/db';
import { routineRepo, timetableRepo } from '@/data/repo';
import { backupReminder } from '@/features/backup/age';
import { isHosted } from '@/lib/claude/host';
import { DEFAULT_ROLLOVER_HOUR, addDays, todayKey, weekdayOf } from '@/lib/dates';
import { buildTimeline, gameMinute } from '@/lib/schedule/schedule';
import { readChecks } from '@/features/coach/read';
import { buildBrief, PROMISE_LATE_DAYS, type BriefInput, type BriefSection } from './build';

/** How far back routine logs are read, for yesterday and for streaks. */
const STREAK_DAYS = 90;

export type BriefData = Omit<BriefInput, 'minute'>;

/** Everything the briefing needs for `today`, or undefined when there is no game. */
export async function readBriefData(today: string): Promise<BriefData | undefined> {
  const profile = await db.profile.get('me');
  if (!profile) return undefined;
  const y = addDays(today, -1);
  const [routines, routineLogs, dated, logs, todos, subjects, meals, checkins, people, timetable] = await Promise.all([
    routineRepo.listActive(),
    db.routineLogs.where('date').between(addDays(today, -STREAK_DAYS), today, true, true).toArray(),
    db.dated.toArray(),
    db.dayLogs.where('date').between(addDays(today, -PROMISE_LATE_DAYS), today, true, true).toArray(),
    db.todos.toArray(),
    db.studySubjects.toArray(),
    db.meals.where('date').equals(y).toArray(),
    db.checkins.where('date').equals(y).toArray(),
    db.people.toArray(),
    timetableRepo.list(),
  ]);
  const todayLog = logs.find((l) => l.date === today);
  const timeline = buildTimeline({ date: today, weekday: weekdayOf(today), entries: timetable, routines, plan: todayLog?.plan ?? [] });
  return {
    today,
    rolloverHour: profile.settings?.rolloverHour ?? DEFAULT_ROLLOVER_HOUR,
    money: !profile.settings?.excludeMoney,
    freshDay: profile.freshStartAt ? profile.freshStartAt.slice(0, 10) : undefined,
    timeline,
    routines,
    routineLogs,
    dated,
    logs,
    todos,
    subjects,
    meals,
    targets: profile.settings?.targets,
    checkins,
    people,
    backupNote: backupReminder(profile.settings, isHosted()),
    // Before the game began nothing can be missed.
    yesterdayMissed: profile.startedAt && todayKey(profile.settings?.rolloverHour ?? DEFAULT_ROLLOVER_HOUR, new Date(profile.startedAt)) > y ? [] : (await readChecks(y, new Date(), profile.settings?.rolloverHour ?? DEFAULT_ROLLOVER_HOUR)).filter((c) => c.state === 'missed').map((c) => c.label.toLowerCase()),
  };
}

/** The briefing for the game day of `now`, or undefined when there is no game. */
export async function readBrief(now: Date = new Date()): Promise<BriefSection[] | undefined> {
  const profile = await db.profile.get('me');
  if (!profile) return undefined;
  const rollover = profile.settings?.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const data = await readBriefData(todayKey(rollover, now));
  return data ? buildBrief({ ...data, minute: gameMinute(now, rollover) }) : undefined;
}

