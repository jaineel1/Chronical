/** Words for a tracker's numbers: values with units, dates, the trend and the pace. Pure. */
import { daysBetween, formatShortDate, weekdayOf } from '@/lib/dates';
import type { Pace, Trend } from './series';

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** 70, 72.5, 12,000, 0.35: at most two decimals, Indian grouping. */
export function fmtNum(v: number): string {
  const r = Math.round(v * 100) / 100;
  return (Object.is(r, -0) ? 0 : r).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

/** One decimal less noise for changes: +0.4, -1.25, +3,000. */
export function fmtSigned(v: number): string {
  const s = fmtNum(Math.abs(v));
  if (s === '0') return '0';
  return `${v > 0 ? '+' : '-'}${s}`;
}

/** "70 kg", "85%", "12,000". */
export function withUnit(v: number | string, unit?: string): string {
  const n = typeof v === 'number' ? fmtNum(v) : v;
  if (!unit) return n;
  return unit === '%' ? `${n}%` : `${n} ${unit}`;
}

/** "Fri 28 Nov". */
export function dayName(key: string): string {
  return `${WEEKDAY[weekdayOf(key)] ?? ''} ${formatShortDate(key)}`;
}

/** "today", "yesterday", or "Fri 28 Nov". */
export function dayLabel(key: string, today: string): string {
  const ago = daysBetween(key, today);
  if (ago === 0) return 'today';
  if (ago === 1) return 'yesterday';
  return dayName(key);
}

/** "in 12 days", "tomorrow", "today", "2 days late". */
export function untilLabel(key: string, today: string): string {
  const d = daysBetween(today, key);
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  if (d > 1) return `in ${d} days`;
  return d === -1 ? '1 day late' : `${-d} days late`;
}

/** True when the change goes the way `better` wants; undefined when there is no better way or no change. */
export function isGood(change: number | undefined, better?: 'up' | 'down'): boolean | undefined {
  if (change === undefined || !better || Math.abs(change) < 1e-9) return undefined;
  return better === 'up' ? change > 0 : change < 0;
}

/** The change a trend shows, when it has one. */
export function trendChange(t: Trend): number | undefined {
  return t.kind === 'none' ? undefined : t.change;
}

/** The window the change covers, in a few words: "on the week before", "in 28 days". */
export function trendWindow(t: Trend): string {
  if (t.kind === 'avg7') return 'on the week before';
  if (t.kind === 'span') return t.days === 1 ? 'in 1 day' : `in ${t.days} days`;
  if (t.kind === 'weekly') return 'a week, on the 4 weeks before';
  return '';
}

/** The trend in a few words and numbers. */
export function trendText(t: Trend, unit?: string): string {
  switch (t.kind) {
    case 'avg7':
      return `7-day average ${withUnit(t.now, unit)}, ${fmtSigned(t.change)} on the week before`;
    case 'span':
      return `${fmtSigned(t.change)} in ${t.days === 1 ? '1 day' : `${t.days} days`} (from ${fmtNum(t.before)})`;
    case 'weekly':
      return t.change === undefined
        ? `${withUnit(t.now, unit)} a week over the last 4 weeks`
        : `${withUnit(t.now, unit)} a week over the last 4 weeks, ${fmtSigned(t.change)} on the 4 before`;
    default:
      return 'one reading so far';
  }
}

/** The pace in numbers, or what happened to the target. Empty with no target. */
export function paceText(p: Pace, unit?: string, today?: string): string {
  switch (p.kind) {
    case 'open':
      return `target ${withUnit(p.target, unit)}, ${fmtSigned(p.left)} to go, no date set`;
    case 'reached':
      return `target ${withUnit(p.target, unit)} reached (now ${fmtNum(p.now)})`;
    case 'past':
      return `target ${withUnit(p.target, unit)} by ${dayName(p.date)} has passed, ${fmtSigned(p.left)} still to go`;
    case 'due': {
      const when = today ? `${dayName(p.date)}, ${untilLabel(p.date, today)}` : dayName(p.date);
      const need = p.daysLeft === 0 ? `needs ${fmtSigned(p.left)} today` : `needs ${fmtSigned(p.need)} a week`;
      const got = p.got === undefined ? 'too few readings in 28 days to tell the pace' : `the last 28 days gave ${fmtSigned(p.got)} a week, ${p.onPace ? 'on pace' : 'behind'}`;
      return `target ${withUnit(p.target, unit)} by ${when}: ${need}; ${got}`;
    }
    default:
      return '';
  }
}

/** A short pace line for the tile: "On pace for 80 kg", "Behind: needs +1.2 a week". */
export function paceShort(p: Pace, unit?: string): string | undefined {
  switch (p.kind) {
    case 'reached':
      return `Target ${withUnit(p.target, unit)} reached`;
    case 'past':
      return `Target date passed, ${fmtSigned(p.left)} to go`;
    case 'open':
      return `${fmtSigned(p.left)} to ${withUnit(p.target, unit)}`;
    case 'due':
      if (p.onPace === undefined) return `Needs ${fmtSigned(p.need)} a week to ${withUnit(p.target, unit)}`;
      return p.onPace ? `On pace for ${withUnit(p.target, unit)}` : `Behind: needs ${fmtSigned(p.need)} a week`;
    default:
      return undefined;
  }
}
