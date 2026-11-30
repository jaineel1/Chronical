/**
 * The arithmetic of a tracker: one value per day, the trend, the pace to a target, the best, weekly
 * buckets and whether a lift has stalled. Pure: readings in, numbers out. Day keys only.
 */
import { addDays, daysBetween, fromDayKey, monthKey, toDayKey } from '@/lib/dates';

export interface Reading {
  date: string;
  value: number;
  note?: string;
  id?: string;
  at?: string;
}

export interface Day {
  date: string;
  value: number;
}

/** What the arithmetic needs from a tracker. */
export interface SeriesOpts {
  better?: 'up' | 'down';
  sum?: boolean;
  target?: number;
  targetDate?: string;
  /** For a sum tracker: the day its target is counted from. */
  targetFrom?: string;
}

/**
 * One value per day, oldest first. Readings are in the order they were kept. A sum tracker adds a
 * day's readings up; otherwise the day's best in the direction of `better`, or its last when unset.
 */
export function daily(readings: readonly Reading[], opts: SeriesOpts = {}): Day[] {
  const byDay = new Map<string, number>();
  for (const r of readings) {
    if (!Number.isFinite(r.value)) continue;
    const had = byDay.get(r.date);
    if (had === undefined) byDay.set(r.date, r.value);
    else if (opts.sum) byDay.set(r.date, had + r.value);
    else if (opts.better === 'up') byDay.set(r.date, Math.max(had, r.value));
    else if (opts.better === 'down') byDay.set(r.date, Math.min(had, r.value));
    else byDay.set(r.date, r.value);
  }
  return [...byDay.entries()].map(([date, value]) => ({ date, value })).sort((a, b) => a.date.localeCompare(b.date));
}

function within(days: readonly Day[], from: string, to: string): Day[] {
  return days.filter((d) => d.date >= from && d.date <= to);
}

function mean(values: readonly number[]): number | undefined {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : undefined;
}

function total(days: readonly Day[]): number {
  return days.reduce((a, d) => a + d.value, 0);
}

export type Trend =
  /** 7-day average against the 7 days before it: enough readings that one day is noise. */
  | { kind: 'avg7'; now: number; before: number; change: number }
  /** The last reading against the one about 28 days before it. */
  | { kind: 'span'; now: number; before: number; change: number; days: number; from: string; to: string }
  /** A sum tracker: per week over the last 4 weeks, against the 4 before (when there were readings then). */
  | { kind: 'weekly'; now: number; before?: number; change?: number }
  | { kind: 'none' };

/** Days with readings that make the 7-day average the measure. */
export const NOISE_DAYS = 5;

export function trend(days: readonly Day[], today: string, opts: SeriesOpts = {}): Trend {
  if (!days.length) return { kind: 'none' };
  if (opts.sum) {
    const recent = within(days, addDays(today, -27), today);
    const older = within(days, addDays(today, -55), addDays(today, -28));
    if (!recent.length && !older.length) return { kind: 'none' };
    const now = total(recent) / 4;
    if (!older.length) return { kind: 'weekly', now };
    const before = total(older) / 4;
    return { kind: 'weekly', now, before, change: now - before };
  }
  const last14 = within(days, addDays(today, -13), today);
  if (last14.length >= NOISE_DAYS) {
    const now = mean(within(days, addDays(today, -6), today).map((d) => d.value));
    const before = mean(within(days, addDays(today, -13), addDays(today, -7)).map((d) => d.value));
    if (now !== undefined && before !== undefined) return { kind: 'avg7', now, before, change: now - before };
  }
  const last = days[days.length - 1]!;
  const earlier = days.slice(0, -1);
  if (!earlier.length) return { kind: 'none' };
  const aim = addDays(last.date, -28);
  let pick = earlier[0]!;
  for (const d of earlier) {
    if (Math.abs(daysBetween(d.date, aim)) < Math.abs(daysBetween(pick.date, aim))) pick = d;
  }
  return { kind: 'span', now: last.value, before: pick.value, change: last.value - pick.value, days: daysBetween(pick.date, last.date), from: pick.date, to: last.date };
}

/** Where the number stands now, for the pace: the 7-day average when readings are dense, else the last. */
export function level(days: readonly Day[], today: string, opts: SeriesOpts = {}): { value: number; basis: 'avg7' | 'last' | 'total' } | undefined {
  if (!days.length) return undefined;
  if (opts.sum) {
    const from = opts.targetFrom ?? days[0]!.date;
    return { value: total(within(days, from, today)), basis: 'total' };
  }
  const t = trend(days, today, opts);
  if (t.kind === 'avg7') return { value: t.now, basis: 'avg7' };
  return { value: days[days.length - 1]!.value, basis: 'last' };
}

/** The change a week over the last 28 days: a least-squares line, or a sum tracker's weekly total. */
export function perWeek28(days: readonly Day[], today: string, opts: SeriesOpts = {}): number | undefined {
  const recent = within(days, addDays(today, -27), today);
  if (opts.sum) return days.length ? total(recent) / 4 : undefined;
  if (recent.length < 2) return undefined;
  const first = recent[0]!.date;
  const xs = recent.map((d) => daysBetween(first, d.date));
  if (xs[xs.length - 1]! < 7) return undefined;
  const mx = mean(xs)!;
  const my = mean(recent.map((d) => d.value))!;
  let num = 0;
  let den = 0;
  recent.forEach((d, i) => {
    num += (xs[i]! - mx) * (d.value - my);
    den += (xs[i]! - mx) ** 2;
  });
  return den ? (num / den) * 7 : undefined;
}

export type Pace =
  | { kind: 'none' }
  /** A target without a date: how far there is to go. */
  | { kind: 'open'; now: number; target: number; left: number }
  | { kind: 'reached'; now: number; target: number; date?: string }
  | { kind: 'past'; now: number; target: number; date: string; left: number }
  | {
      kind: 'due';
      now: number;
      basis: 'avg7' | 'last' | 'total';
      target: number;
      date: string;
      daysLeft: number;
      left: number;
      /** What each week from now has to bring (signed). */
      need: number;
      /** What a week brought over the last 28 days (signed), when it can be told. */
      got?: number;
      onPace?: boolean;
    };

/** Which way the target lies: `better` when set, else from the first reading towards the target. */
export function direction(days: readonly Day[], opts: SeriesOpts): 'up' | 'down' {
  if (opts.better) return opts.better;
  if (opts.sum) return 'up';
  const first = days[0]?.value;
  return opts.target !== undefined && first !== undefined && opts.target < first ? 'down' : 'up';
}

export function pace(days: readonly Day[], today: string, opts: SeriesOpts = {}): Pace {
  if (opts.target === undefined || !Number.isFinite(opts.target)) return { kind: 'none' };
  const at = level(days, today, opts);
  if (!at) return { kind: 'none' };
  const target = opts.target;
  const dir = direction(days, opts);
  const left = target - at.value;
  const reached = dir === 'up' ? at.value >= target : at.value <= target;
  if (reached) return { kind: 'reached', now: at.value, target, date: opts.targetDate };
  if (!opts.targetDate) return { kind: 'open', now: at.value, target, left };
  const daysLeft = daysBetween(today, opts.targetDate);
  if (daysLeft < 0) return { kind: 'past', now: at.value, target, date: opts.targetDate, left };
  const need = (left / Math.max(daysLeft, 1)) * 7;
  const got = perWeek28(days, today, opts);
  const onPace = got === undefined ? undefined : dir === 'up' ? got >= need : got <= need;
  return { kind: 'due', now: at.value, basis: at.basis, target, date: opts.targetDate, daysLeft, left, need, got, onPace };
}

/** The best day (a sum tracker: the best Monday week), when `better` says which way is best. */
export function best(days: readonly Day[], opts: SeriesOpts = {}): Day | undefined {
  if (!opts.better || !days.length) return undefined;
  const pool = opts.sum ? weekTotals(days) : days;
  let b = pool[0];
  for (const d of pool) if (b && (opts.better === 'up' ? d.value > b.value : d.value < b.value)) b = d;
  return b;
}

/** Monday of the week a day key falls in. */
export function weekStart(key: string): string {
  const d = fromDayKey(key);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return toDayKey(d);
}

function weekTotals(days: readonly Day[]): Day[] {
  const m = new Map<string, number>();
  for (const d of days) m.set(weekStart(d.date), (m.get(weekStart(d.date)) ?? 0) + d.value);
  return [...m.entries()].map(([date, value]) => ({ date, value })).sort((a, b) => a.date.localeCompare(b.date));
}

export interface Week {
  /** Monday's day key. */
  start: string;
  /** Average (a sum tracker: total); undefined for a week with no reading (a sum tracker's is 0). */
  value?: number;
  count: number;
}

/** The last `n` Monday weeks up to today's, oldest first. */
export function weeks(days: readonly Day[], today: string, n = 12, opts: SeriesOpts = {}): Week[] {
  const out: Week[] = [];
  const thisWeek = weekStart(today);
  for (let i = n - 1; i >= 0; i--) {
    const start = addDays(thisWeek, -7 * i);
    const inside = within(days, start, addDays(start, 6));
    const value = opts.sum ? total(inside) : mean(inside.map((d) => d.value));
    out.push({ start, value, count: inside.length });
  }
  return out;
}

/** A sum tracker's total for today's calendar month. */
export function monthTotal(days: readonly Day[], today: string): number {
  const m = monthKey(today);
  return total(days.filter((d) => monthKey(d.date) === m && d.date <= today));
}

/**
 * Three sessions in a row without beating the one before them, in the direction of `better`.
 * Only for trackers with a direction that do not add up.
 */
export function stalled(days: readonly Day[], opts: SeriesOpts = {}): boolean {
  if (!opts.better || opts.sum || days.length < 4) return false;
  const ref = days[days.length - 4]!.value;
  const last3 = days.slice(-3).map((d) => d.value);
  return opts.better === 'up' ? Math.max(...last3) <= ref : Math.min(...last3) >= ref;
}

/** The points a chart draws: days in range, or a sum tracker's weekly totals. */
export function chartPoints(days: readonly Day[], today: string, rangeDays: number | 'all', opts: SeriesOpts = {}): Day[] {
  const from = rangeDays === 'all' ? '0000-00-00' : addDays(today, -(rangeDays - 1));
  if (!opts.sum) return within(days, from, today);
  const first = days[0]?.date;
  if (!first) return [];
  const start = weekStart(rangeDays === 'all' || first > from ? first : from);
  const out: Day[] = [];
  for (let w = start; w <= today; w = addDays(w, 7)) out.push({ date: w, value: total(within(days, w, addDays(w, 6))) });
  return out;
}
