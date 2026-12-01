/**
 * The cut, from weights in day logs (pure). Weekly averages (the last 7 days against the 7 before), a
 * 28-day trend, and against a target: the pace needed and the pace so far, in kg per week, and days left.
 * Words stay neutral: numbers and pace only.
 */
import { addDays, daysBetween } from '@/lib/dates';

export interface Weigh {
  date: string;
  kg: number;
}

export interface CutTarget {
  targetKg?: number;
  byDate?: string;
  startKg?: number;
  startDate?: string;
}

/** Days the trend line covers, today included. */
export const TREND_DAYS = 28;
/** The pace needed above this share of body weight a week makes the date tight. */
export const TIGHT_SHARE = 0.01;

export interface CutSummary {
  /** Mean of the last 7 days' weights (today included), and how many there were. */
  thisWeek?: number;
  thisWeekN: number;
  /** Mean of the 7 days before. */
  lastWeek?: number;
  lastWeekN: number;
  /** thisWeek − lastWeek. */
  change?: number;
  /** The weights of the last 28 days, oldest first. */
  trend: Weigh[];
  /** This week's average, else the newest weight in the window. */
  current?: number;
  /** kg a week over the last 28 days (least squares); negative is down. Needs readings 7+ days apart. */
  paceSoFar?: number;
  /** kg a week from the start to now, when a start is set. */
  paceSinceStart?: number;
  /** Days to the target date (0 on the day, negative after). */
  daysLeft?: number;
  /** kg a week still needed to reach the target by the date; undefined without both or once the date is past. */
  paceNeeded?: number;
  /** kg still to go (target − current): negative to lose. */
  toGo?: number;
  /** The pace needed is above 1% of body weight a week. */
  tight: boolean;
}

function mean(xs: readonly number[]): number | undefined {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Least-squares slope in kg per week; undefined with fewer than two readings or a span under 7 days. */
export function slopePerWeek(points: readonly Weigh[]): number | undefined {
  if (points.length < 2) return undefined;
  const first = points.reduce((a, p) => (p.date < a ? p.date : a), points[0]!.date);
  const xs = points.map((p) => daysBetween(first, p.date));
  if (Math.max(...xs) < 7) return undefined;
  const mx = mean(xs)!;
  const my = mean(points.map((p) => p.kg))!;
  let num = 0;
  let den = 0;
  points.forEach((p, i) => {
    num += (xs[i]! - mx) * (p.kg - my);
    den += (xs[i]! - mx) ** 2;
  });
  return den ? (num / den) * 7 : undefined;
}

/** Everything the screen, the look and the context say, from the weights (any order) and the target. */
export function cutSummary(weights: readonly Weigh[], target: CutTarget | undefined, today: string): CutSummary {
  const within = (from: number, to: number) => weights.filter((w) => w.date >= addDays(today, from) && w.date <= addDays(today, to));
  const week = within(-6, 0).map((w) => w.kg);
  const prev = within(-13, -7).map((w) => w.kg);
  const trend = within(-(TREND_DAYS - 1), 0).sort((a, b) => a.date.localeCompare(b.date));
  const thisWeek = mean(week);
  const lastWeek = mean(prev);
  const current = thisWeek ?? trend.at(-1)?.kg;
  const out: CutSummary = {
    thisWeek,
    thisWeekN: week.length,
    lastWeek,
    lastWeekN: prev.length,
    change: thisWeek !== undefined && lastWeek !== undefined ? thisWeek - lastWeek : undefined,
    trend,
    current,
    paceSoFar: slopePerWeek(trend),
    tight: false,
  };
  if (target?.startKg !== undefined && target.startDate && current !== undefined) {
    // This week's average sits about 3 days back.
    const days = daysBetween(target.startDate, addDays(today, thisWeek !== undefined ? -3 : 0));
    if (days >= 7) out.paceSinceStart = ((current - target.startKg) / days) * 7;
  }
  if (target?.byDate) out.daysLeft = daysBetween(today, target.byDate);
  if (target?.targetKg !== undefined && current !== undefined) {
    out.toGo = target.targetKg - current;
    if (out.daysLeft !== undefined && out.daysLeft > 0) {
      out.paceNeeded = (out.toGo / out.daysLeft) * 7;
      out.tight = Math.abs(out.paceNeeded) > current * TIGHT_SHARE;
    }
  }
  return out;
}

/** "-0.42 kg a week", "+0.1 kg a week", "0 kg a week". */
export function paceWords(kgWeek: number): string {
  const r = round2(kgWeek);
  return `${r > 0 ? '+' : r < 0 ? '-' : ''}${fmtKg(Math.abs(r))} kg a week`;
}

/** 72.4, 72.45, 70: at most two decimals. */
export function fmtKg(kg: number): string {
  const r = round2(kg);
  return String(Object.is(r, -0) ? 0 : r);
}

/** "-0.3", "+0.15", "0". */
export function signedKg(kg: number): string {
  const r = round2(kg);
  return r > 0 ? `+${fmtKg(r)}` : r < 0 ? `-${fmtKg(-r)}` : '0';
}

/** The one line when the pace needed is above 1% of body weight a week. Neutral, no advice. */
export const TIGHT_LINE = 'The pace needed is above 1% of body weight a week, so this date is tight.';

/** The block for Claude: target, weekly average, pace, days left. At most 300 characters. */
export const CUT_CONTEXT_CHARS = 300;

export function cutContextText(s: CutSummary, target: CutTarget | undefined): string | undefined {
  if (s.thisWeek === undefined && !target?.targetKg) return undefined;
  const parts: string[] = [];
  if (target?.targetKg !== undefined) parts.push(`Target ${fmtKg(target.targetKg)} kg${target.byDate ? ` by ${target.byDate}` : ''}${s.daysLeft !== undefined ? ` (${s.daysLeft} days left)` : ''}.`);
  if (s.thisWeek !== undefined) parts.push(`7-day average ${fmtKg(s.thisWeek)} kg${s.change !== undefined ? ` (${signedKg(s.change)} on the week before)` : ''}.`);
  if (s.paceSoFar !== undefined) parts.push(`Pace so far ${paceWords(s.paceSoFar)}.`);
  if (s.paceNeeded !== undefined) parts.push(`Needed ${paceWords(s.paceNeeded)}${s.tight ? ', above 1% a week' : ''}.`);
  const text = `## Cut\n${parts.join(' ')}`;
  return text.length <= CUT_CONTEXT_CHARS ? text : `${text.slice(0, CUT_CONTEXT_CHARS - 1).trimEnd()}…`;
}
