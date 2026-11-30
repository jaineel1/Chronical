/** Words for the notebook: how long ago a page was written. Pure. */
import { daysBetween, formatShortDate, todayKey, weekdayOf } from '@/lib/dates';

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The game day an ISO time belongs to (the rollover hour applies). */
export function dayOfIso(iso: string, rollover?: number): string | undefined {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? undefined : todayKey(rollover, d);
}

/** "today", "yesterday", "3 days ago", "2 weeks ago", then the date: "Fri 28 Nov". */
export function agoLabel(iso: string, today: string, rollover?: number): string {
  const day = dayOfIso(iso, rollover);
  if (!day) return 'some time ago';
  const n = daysBetween(day, today);
  if (n <= 0) return 'today';
  if (n === 1) return 'yesterday';
  if (n < 14) return `${n} days ago`;
  if (n < 56) return `${Math.floor(n / 7)} weeks ago`;
  return `on ${WEEKDAY[weekdayOf(day)] ?? ''} ${formatShortDate(day)}`;
}
