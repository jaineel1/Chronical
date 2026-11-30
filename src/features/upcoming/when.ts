/** Words for dates and sizes on the coming-up list: "Fri 28 Nov", "in 12 days", "2 days late", "6 h". Pure. */
import { DATED_KINDS, type DatedItem, type DatedKind } from '@/data/types';
import { addDays, daysBetween, fromDayKey } from '@/lib/dates';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** 'HH:MM' on a 24-hour clock; a one-digit hour ("9:30") is padded. Undefined for anything else. */
export function timeOf(v: unknown): string | undefined {
  const s = typeof v === 'string' ? v.trim() : '';
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) return undefined;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h <= 23 && min <= 59 ? `${String(h).padStart(2, '0')}:${m[2]}` : undefined;
}

/** A kind from DATED_KINDS, read loosely ("Exam", "follow up", "followup"). */
export function kindOf(v: unknown): DatedKind | undefined {
  const s = typeof v === 'string' ? v.trim().toLowerCase().replace(/[\s_]+/g, '-') : '';
  const k = s === 'followup' ? 'follow-up' : s;
  return (DATED_KINDS as readonly string[]).includes(k) ? (k as DatedKind) : undefined;
}

/** 'Fri 28 Nov' */
export function dayShort(key: string): string {
  const d = fromDayKey(key);
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** 'Fri' */
export function weekdayShort(key: string): string {
  return DAYS[fromDayKey(key).getDay()] ?? '';
}

export function lateWords(days: number): string {
  return days === 1 ? '1 day late' : `${days} days late`;
}

/**
 * How far away, for a row: '2 days late', 'Today 10:00', 'Tomorrow', 'Fri' (this coming week),
 * 'in 12 days'. The time follows the day when it has one.
 */
export function whenWords(key: string, today: string, time?: string): string {
  const n = daysBetween(today, key);
  const t = time ? ` ${time}` : '';
  if (n < 0) return lateWords(-n);
  if (n === 0) return `Today${t}`;
  if (n === 1) return `Tomorrow${t}`;
  if (n < 7) return `${weekdayShort(key)}${t}`;
  return `in ${n} days`;
}

/** '6 h', '1.5 h' */
export function hoursText(h: number): string {
  return `${Math.round(h * 10) / 10} h`;
}

/** Sum of the hours still needed, to one decimal. */
export function hoursOf(items: readonly DatedItem[]): number {
  return Math.round(items.reduce((s, i) => s + (i.hoursLeft ?? 0), 0) * 10) / 10;
}

/** The Monday of the week a day is in. */
export function weekStart(key: string): string {
  return addDays(key, -((fromDayKey(key).getDay() + 6) % 7));
}

/** 'This week', 'Next week', 'Week of 15 Dec' (its Monday), for a day on or after today's week. */
export function weekLabel(key: string, today: string): string {
  const diff = daysBetween(weekStart(today), weekStart(key)) / 7;
  if (diff === 0) return 'This week';
  if (diff === 1) return 'Next week';
  const mon = fromDayKey(weekStart(key));
  return `Week of ${mon.getDate()} ${MONTHS[mon.getMonth()]}`;
}

/** 'December', or 'January 2027' when it is not this year. */
export function monthLabel(key: string, today: string): string {
  const d = fromDayKey(key);
  const name = MONTHS_LONG[d.getMonth()] ?? '';
  return key.slice(0, 4) === today.slice(0, 4) ? name : `${name} ${d.getFullYear()}`;
}
