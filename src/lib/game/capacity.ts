/**
 * What actually gets done: from the last 28 days of day plans and routine logs, how many planned hours
 * he ticks done on days with classes and on free days, and how often a block or a windowed routine is
 * done in each part of the day. Routines archived by a fresh start count on the days they were in the
 * game: that history is evidence. An unticked block is "not ticked", never "missed": the plan is a
 * suggestion and ticking is optional. Pure.
 */
import type { DayLog, PlanBlock, Routine, RoutineLog, TimetableEntry } from '@/data/types';
import { DEFAULT_ROLLOVER_HOUR, addDays, weekdayOf } from '@/lib/dates';
import { isScheduled } from '@/lib/game/daily';
import { countsOn, logSpans } from '@/lib/game/potential';
import { buildTimeline, parseTime, parseWindow } from '@/lib/schedule/schedule';

export const CAPACITY_DAYS = 28;
/** Under this many blocks and windowed routines of evidence, nothing is said. */
export const CAPACITY_MIN_EVIDENCE = 10;
/** A band done less often than this is one Claude must not plan into without saying so. */
export const LOW_BAND_RATE = 0.25;

export type BandId = 'early' | 'morning' | 'afternoon' | 'evening' | 'late';

export const BANDS: readonly { id: BandId; label: string; from: number; to: number }[] = [
  { id: 'early', label: 'before 8', from: 0, to: 8 * 60 },
  { id: 'morning', label: '8 to 12', from: 8 * 60, to: 12 * 60 },
  { id: 'afternoon', label: '12 to 17', from: 12 * 60, to: 17 * 60 },
  { id: 'evening', label: '17 to 21', from: 17 * 60, to: 21 * 60 },
  { id: 'late', label: 'after 21', from: 21 * 60, to: 48 * 60 },
];

export interface DayTypeCapacity {
  /** Days of this type that had a plan. */
  days: number;
  plannedHours: number;
  /** Hours of blocks ticked done. */
  doneHours: number;
}

export interface BandRate {
  id: BandId;
  label: string;
  /** Blocks and windowed routines that started in this band. */
  total: number;
  done: number;
}

export interface Capacity {
  from: string;
  to: string;
  classDays: DayTypeCapacity;
  freeDays: DayTypeCapacity;
  bands: BandRate[];
  /** Plan blocks and windowed routine days counted. */
  evidence: number;
  blocks: number;
}

export interface CapacityInput {
  /** Today: the window is the 28 days before it; today is still going, so it is left out. */
  today: string;
  logs: readonly Pick<DayLog, 'date' | 'plan'>[];
  /** Every routine, archived ones too. */
  routines: readonly Routine[];
  routineLogs: readonly Pick<RoutineLog, 'routineId' | 'date' | 'done'>[];
  entries: readonly TimetableEntry[];
  rolloverHour?: number;
  days?: number;
}

/** A clock minute on the game day: from midnight to the rollover it is the day's late tail. */
function onDay(clock: number, rolloverHour: number): number {
  return clock < rolloverHour * 60 ? clock + 24 * 60 : clock;
}

function bandOf(minute: number): BandId {
  return (BANDS.find((b) => minute >= b.from && minute < b.to) ?? BANDS[BANDS.length - 1]!).id;
}

function blockMinutes(b: PlanBlock, rolloverHour: number): { start: number; length: number } | undefined {
  const s = parseTime(b.start);
  const e = parseTime(b.end);
  if (s === undefined || e === undefined) return undefined;
  const start = onDay(s, rolloverHour);
  const endClock = e === rolloverHour * 60 ? e + 24 * 60 : onDay(e, rolloverHour);
  const length = endClock - start;
  return length > 0 ? { start, length } : undefined;
}

function hasClasses(entries: readonly TimetableEntry[], date: string): boolean {
  return buildTimeline({ date, weekday: weekdayOf(date), entries, routines: [] }).some((b) => b.kind === 'class' || b.kind === 'lab');
}

export function capacity(input: CapacityInput): Capacity {
  const rollover = input.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const span = input.days ?? CAPACITY_DAYS;
  const from = addDays(input.today, -span);
  const to = addDays(input.today, -1);
  const byDate = new Map(input.logs.map((l) => [l.date, l]));
  const spans = logSpans(input.routineLogs);
  const doneOn = new Set(input.routineLogs.filter((l) => l.done).map((l) => `${l.routineId}|${l.date}`));
  const windowed = input.routines.map((r) => ({ r, w: parseWindow(r.window) })).filter((x) => x.w);

  const classDays: DayTypeCapacity = { days: 0, plannedHours: 0, doneHours: 0 };
  const freeDays: DayTypeCapacity = { days: 0, plannedHours: 0, doneHours: 0 };
  const bands = new Map<BandId, BandRate>(BANDS.map((b) => [b.id, { id: b.id, label: b.label, total: 0, done: 0 }]));
  let blocks = 0;
  let routineDays = 0;

  for (let d = from; d <= to; d = addDays(d, 1)) {
    const plan = byDate.get(d)?.plan ?? [];
    let planned = 0;
    let done = 0;
    for (const b of plan) {
      const m = blockMinutes(b, rollover);
      if (!m) continue;
      blocks++;
      planned += m.length;
      const band = bands.get(bandOf(m.start))!;
      band.total++;
      if (b.done) {
        done += m.length;
        band.done++;
      }
    }
    if (planned > 0) {
      const type = hasClasses(input.entries, d) ? classDays : freeDays;
      type.days++;
      type.plannedHours += planned / 60;
      type.doneHours += done / 60;
    }
    const weekday = weekdayOf(d);
    for (const { r, w } of windowed) {
      const s = spans.get(r.id);
      if (!isScheduled(r, weekday) || !countsOn(r, d, rollover, s?.first, s?.last)) continue;
      routineDays++;
      const band = bands.get(bandOf(onDay(w!.start, rollover)))!;
      band.total++;
      if (doneOn.has(`${r.id}|${d}`)) band.done++;
    }
  }
  const round = (x: DayTypeCapacity) => ({ ...x, plannedHours: Math.round(x.plannedHours * 10) / 10, doneHours: Math.round(x.doneHours * 10) / 10 });
  return { from, to, classDays: round(classDays), freeDays: round(freeDays), bands: [...bands.values()], evidence: blocks + routineDays, blocks };
}

function perDay(hours: number, days: number): string {
  return String(Math.round((hours / days) * 10) / 10);
}

function dayTypeLine(label: string, t: DayTypeCapacity): string | undefined {
  if (!t.days) return undefined;
  return `${label}: ${perDay(t.plannedHours, t.days)} h planned a day, ${perDay(t.doneHours, t.days)} h ticked done (${t.days} ${t.days === 1 ? 'day' : 'days'} with a plan).`;
}

/** The share as "3 of 8". */
function rate(b: BandRate): string {
  return `${b.label} ${b.done} of ${b.total}`;
}

/** "What actually gets done", at most 600 characters; undefined under 10 pieces of evidence. */
export function capacityBlock(c: Capacity): string | undefined {
  if (c.evidence < CAPACITY_MIN_EVIDENCE) return undefined;
  const lines = [`Last ${CAPACITY_DAYS} days. An unticked block is not ticked, not missed.`];
  const cls = dayTypeLine('Days with classes', c.classDays);
  const free = dayTypeLine('Free days', c.freeDays);
  if (cls) lines.push(cls);
  if (free) lines.push(free);
  const seen = c.bands.filter((b) => b.total > 0);
  if (seen.length) lines.push(`Done by time of day (blocks and windowed routines): ${seen.map(rate).join(', ')}.`);
  const rated = seen.filter((b) => b.total >= 3);
  const best = [...rated].sort((a, b) => b.done / b.total - a.done / a.total || b.total - a.total)[0];
  if (best) lines.push(`Best record: ${best.label}.`);
  const low = rated.filter((b) => b.done / b.total < LOW_BAND_RATE).map((b) => b.label);
  if (low.length) lines.push(`Under one in four: ${low.join(', ')}.`);
  let text = `## What actually gets done\n${lines.join('\n')}`;
  if (text.length > 600) text = `${text.slice(0, 597).trimEnd()}...`;
  return text;
}
