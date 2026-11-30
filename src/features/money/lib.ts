/** Money words and numbers for the screen and the part. Pure. */
import { formatShortDate, fromDayKey, monthKey, weekdayOf } from '@/lib/dates';

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const INR = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

/** '₹1,25,000' (Indian digit grouping), paise only when there are some. */
export function rupees(n: number): string {
  return `₹${INR.format(Math.round(n * 100) / 100)}`;
}

/** 'Fri 28 Nov' */
export function dayLabel(key: string): string {
  return `${WEEKDAY[weekdayOf(key)] ?? ''} ${formatShortDate(key)}`;
}

/** 'November 2026' */
export function monthLabel(month: string): string {
  const d = fromDayKey(`${monthKey(month)}-01`);
  return `${MONTHS[d.getMonth()] ?? ''} ${d.getFullYear()}`;
}

/** 'YYYY-MM' from a route rest ('2026-11'), or undefined. */
export function monthFromPath(rest: string | undefined): string | undefined {
  const m = /^(\d{4})-(\d{2})$/.exec((rest ?? '').replace(/^\/+|\/+$/g, ''));
  if (!m) return undefined;
  const mm = Number(m[2]);
  return mm >= 1 && mm <= 12 ? `${m[1]}-${m[2]}` : undefined;
}

/** Days with their lines, latest day first, lines in the order they were said. */
export function byDayDesc<T extends { date: string }>(rows: readonly T[]): { date: string; rows: T[] }[] {
  const map = new Map<string, T[]>();
  for (const r of rows) map.set(r.date, [...(map.get(r.date) ?? []), r]);
  return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([date, rs]) => ({ date, rows: rs }));
}
