/**
 * Which day the Day place is showing, read from the path. `/now/:date` and `/food/:date` carry a day; every
 * other screen of the place is about today and draws no arrows. Pure.
 */
import { addDays, daysBetween, fromDayKey } from '@/lib/dates';

export type DayScreen = 'now' | 'food';

/** How far ahead the Now screen goes. */
export const NOW_DAYS_AHEAD = 14;

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** True for a real 'YYYY-MM-DD' (2026-02-30 is not). */
export function isDayKey(s: string | undefined): s is string {
  return !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && addDays(s, 0) === s;
}

export interface DayRoute {
  /** The screen with a per-day view this path is on, or none. */
  screen?: DayScreen;
  /** The day in the path; absent for today and for screens with no per-day view. */
  date?: string;
}

export function parseDayRoute(pathname: string): DayRoute {
  const path = (pathname.split(/[?#]/)[0] ?? '').replace(/\/+$/, '');
  const m = /^\/(now|food)(?:\/([^/]+))?$/.exec(path);
  if (!m) return {};
  const screen = m[1] as DayScreen;
  return isDayKey(m[2]) ? { screen, date: m[2] } : { screen };
}

/** The path of a screen's day: today is the bare path. */
export function dayPath(screen: DayScreen, date: string, today: string): string {
  return date === today ? `/${screen}` : `/${screen}/${date}`;
}

/** The first line of the header: "Sunday · Today", "Monday · Tomorrow", or just the weekday. */
export function dayEyebrow(date: string, today: string): string {
  const weekday = WEEKDAYS[fromDayKey(date).getDay()] ?? '';
  const n = daysBetween(today, date);
  const rel = n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : '';
  return rel ? `${weekday} · ${rel}` : weekday;
}

/** The large date: "29 November". */
export function dayHeading(date: string): string {
  const d = fromDayKey(date);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** The previous and next day a screen's arrows go to; `null` where the arrow is disabled. */
export function dayNeighbours(screen: DayScreen, date: string, today: string): { prev: string; next: string | null } {
  const last = screen === 'now' ? addDays(today, NOW_DAYS_AHEAD) : today;
  const next = addDays(date, 1);
  return { prev: addDays(date, -1), next: next > last ? null : next };
}
