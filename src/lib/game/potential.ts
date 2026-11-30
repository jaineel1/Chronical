/**
 * Where each pillar is heading. Two straight lines from today, 90 days out: one at the pace of the
 * last 14 days (days with no closed log count as zero), one with every scheduled routine done.
 * Arithmetic on the game's own rules, not a prediction: Claude's nightly adjustments (-3 to +3) can
 * move a pillar beyond either line. Pure.
 */
import { PILLARS, type DayLog, type Pillar, type Routine, type RoutineLog, type StatDelta } from '@/data/types';
import { DEFAULT_ROLLOVER_HOUR, addDays, daysBetween, weekdayOf } from '@/lib/dates';
import { gameDayOf } from './calendar';
import { existedOn, isScheduled, resolveTarget } from './daily';
import { levelFromPoints } from './level';

export const POTENTIAL_DAYS = 90;
export const PACE_WINDOW_DAYS = 14;

export interface PotentialRow {
  pillar: Pillar;
  points: number;
  level: number;
  /** Pillar points a day over the window. */
  pacePerDay: number;
  /** Pillar points a day with every scheduled routine done. */
  ceilingPerDay: number;
  /**
   * Share of the pillar's scheduled routine weight that was done over the window, 0..1, read from the
   * routine logs when they are given (pace / ceiling, clamped, when they are not). Missing when no
   * routine of the pillar was due in the window.
   */
  share?: number;
  /** Level in `days` days at this pace. */
  atPace: number;
  /** Level in `days` days with every routine done. */
  atCeiling: number;
}

function zero(): Record<Pillar, number> {
  return { BODY: 0, SKIN: 0, MIND: 0, WORK: 0, DOPAMINE: 0 };
}

/**
 * How far each pillar's points move for a night's lines. A pillar is the mean of its four sub-stats,
 * so "Body +2" (all four move) is 2 points and "Body/Endurance +2" (one moves) is half a point.
 */
export function pillarPointsMoved(stats: readonly StatDelta[]): Record<Pillar, number> {
  const out = zero();
  for (const s of stats) {
    if (typeof s.delta !== 'number' || !Number.isFinite(s.delta)) continue;
    const t = resolveTarget(s.target);
    if (t.kind === 'pillar') out[t.pillar] += s.delta;
    else if (t.kind === 'sub') out[t.pillar] += s.delta / 4;
  }
  return out;
}

/** Points a day per pillar when every active routine is done on each day it is scheduled. */
export function ceilingPerDay(routines: readonly Pick<Routine, 'pillar' | 'weight' | 'days' | 'archived'>[]): Record<Pillar, number> {
  const out = zero();
  for (const r of routines) {
    if (r.archived) continue;
    const perWeek = r.days.length === 0 ? 7 : new Set(r.days).size;
    // One sub-stat moves by the weight, so the pillar moves by a quarter of it.
    out[r.pillar] += (Math.max(0, r.weight) * perWeek) / 7 / 4;
  }
  return out;
}

type ScoredLog = Pick<DayLog, 'date' | 'routineStats' | 'stats' | 'statsAppliedAt'>;

/**
 * Points a day per pillar over the `windowDays` before `today`, from the nights whose stats were
 * applied. A game younger than the window is averaged over its own age.
 */
export function pacePerDay(logs: readonly ScoredLog[], today: string, startedOn?: string, windowDays = PACE_WINDOW_DAYS): Record<Pillar, number> {
  const from = addDays(today, -windowDays);
  const age = startedOn ? daysBetween(startedOn, today) : windowDays;
  const span = Math.max(1, Math.min(windowDays, age));
  const out = zero();
  for (const log of logs) {
    if (!log.statsAppliedAt || log.date < from || log.date >= today) continue;
    const moved = pillarPointsMoved([...(log.routineStats ?? []), ...log.stats]);
    for (const p of PILLARS) out[p] += moved[p];
  }
  for (const p of PILLARS) out[p] /= span;
  return out;
}

type ShareRoutine = Pick<Routine, 'pillar' | 'weight' | 'days' | 'archived'> & Partial<Pick<Routine, 'id' | 'archivedAt' | 'createdAt'>>;
type ShareLog = Pick<RoutineLog, 'routineId' | 'date' | 'done'>;

/**
 * Was the routine part of the game on `date`? It existed (created by then, or logged by then), and it
 * was not archived yet: before `archivedAt` when that is known, otherwise through its last log.
 */
export function countsOn(
  routine: Pick<Routine, 'createdAt' | 'archived' | 'archivedAt'>,
  date: string,
  rolloverHour = DEFAULT_ROLLOVER_HOUR,
  earliestLog?: string,
  latestLog?: string,
): boolean {
  if (!existedOn(routine, date, rolloverHour, earliestLog)) return false;
  if (!routine.archived) return true;
  if (routine.archivedAt) return date < gameDayOf(routine.archivedAt, rolloverHour);
  return !!latestLog && date <= latestLog;
}

/** First and last log date of each routine. */
export function logSpans(logs: readonly Pick<RoutineLog, 'routineId' | 'date'>[]): Map<string, { first: string; last: string }> {
  const out = new Map<string, { first: string; last: string }>();
  for (const l of logs) {
    const cur = out.get(l.routineId);
    if (!cur) out.set(l.routineId, { first: l.date, last: l.date });
    else {
      if (l.date < cur.first) cur.first = l.date;
      if (l.date > cur.last) cur.last = l.date;
    }
  }
  return out;
}

/**
 * Per pillar, the share of scheduled routine weight done on the `windowDays` before `today` (today is
 * still running, so it is left out), counting each routine only on days it was part of the game.
 */
export function routineShare(
  routines: readonly ShareRoutine[],
  logs: readonly ShareLog[],
  today: string,
  opts: { startedOn?: string; rolloverHour?: number; windowDays?: number } = {},
): Partial<Record<Pillar, number>> {
  const windowDays = opts.windowDays ?? PACE_WINDOW_DAYS;
  const spans = logSpans(logs);
  const done = new Set(logs.filter((l) => l.done).map((l) => `${l.routineId}|${l.date}`));
  const due = zero();
  const got = zero();
  for (let i = windowDays; i >= 1; i--) {
    const d = addDays(today, -i);
    if (opts.startedOn && d < opts.startedOn) continue;
    const weekday = weekdayOf(d);
    for (const r of routines) {
      if (!r.id || !r.createdAt || !isScheduled(r, weekday)) continue;
      const span = spans.get(r.id);
      if (!countsOn({ createdAt: r.createdAt, archived: r.archived, archivedAt: r.archivedAt }, d, opts.rolloverHour, span?.first, span?.last)) continue;
      const w = Math.max(0, r.weight);
      due[r.pillar] += w;
      if (done.has(`${r.id}|${d}`)) got[r.pillar] += w;
    }
  }
  const out: Partial<Record<Pillar, number>> = {};
  for (const p of PILLARS) if (due[p] > 0) out[p] = got[p] / due[p];
  return out;
}

export interface PotentialInput {
  pillars: Partial<Record<Pillar, { points: number }>>;
  routines: readonly ShareRoutine[];
  logs: readonly ScoredLog[];
  today: string;
  /** Day key of the first game day. */
  startedOn?: string;
  days?: number;
  /**
   * The routine logs. With them (and routines that carry id and createdAt, archived ones included),
   * `share` is what was done of what was due; without them it is pace over ceiling.
   */
  routineLogs?: readonly ShareLog[];
  rolloverHour?: number;
}

export function potential({ pillars, routines, logs, today, startedOn, days = POTENTIAL_DAYS, routineLogs, rolloverHour }: PotentialInput): PotentialRow[] {
  const ceiling = ceilingPerDay(routines);
  const pace = pacePerDay(logs, today, startedOn);
  const shares = routineLogs ? routineShare(routines, routineLogs, today, { startedOn, rolloverHour }) : undefined;
  return PILLARS.map((pillar) => {
    const points = pillars[pillar]?.points ?? 0;
    const c = ceiling[pillar];
    return {
      pillar,
      points,
      level: levelFromPoints(points),
      pacePerDay: pace[pillar],
      ceilingPerDay: c,
      share: shares ? shares[pillar] : c > 0 ? Math.max(0, Math.min(1, pace[pillar] / c)) : undefined,
      atPace: levelFromPoints(Math.max(0, points + pace[pillar] * days)),
      atCeiling: levelFromPoints(points + c * days),
    };
  });
}
