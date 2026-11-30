/**
 * How he has been, from his check-ins: words for a mood, day averages, the last weeks, the feelings
 * he names most, and what goes with better days. Pure. Nothing here scores him: these are his own
 * numbers said back, and a pattern is only ever numbers that go together, never a cause.
 */
import type { Checkin, DayLog } from '@/data/types';
import { addDays, formatShortDate, weekdayOf } from '@/lib/dates';

/** The five steps, from 1 to 5. */
export const MOOD_WORDS = ['Very low', 'Low', 'Okay', 'Good', 'Very good'] as const;

/** Eight common words offered as chips on the screen. */
export const COMMON_FEELINGS = ['calm', 'happy', 'hopeful', 'tired', 'anxious', 'stressed', 'sad', 'lonely'] as const;

/** Days a pattern needs on each side before it is said. */
export const PATTERN_SIDE_MIN = 4;
/** Days with a check-in before any pattern is said. */
export const PATTERN_DAYS_MIN = 10;
/** The smallest difference of average mood that counts as a clear gap. */
export const PATTERN_GAP = 0.5;
/** How far back patterns look. */
export const PATTERN_WINDOW = 60;

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Okay" for 3; '' for anything off the scale. */
export function moodWord(mood: number): string {
  return MOOD_WORDS[Math.round(mood) - 1] ?? '';
}

/**
 * A mood from what was sent: a whole step 1 to 5 (a number or "4"), or one of the five step words
 * ("very low", "okay"). Undefined for anything else: a check-in is never guessed.
 */
export function moodOf(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 1 && v <= 5 ? v : undefined;
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toLowerCase().replace(/\s+/g, ' ');
  if (/^[1-5]$/.test(s)) return Number(s);
  const i = MOOD_WORDS.findIndex((w) => w.toLowerCase() === s);
  return i >= 0 ? i + 1 : undefined;
}

/** One decimal, as said: 3.9, 4. */
export function one(n: number): string {
  return String(Math.round(n * 10) / 10);
}

/** "Fri 28 Nov". */
export function dayName(key: string): string {
  return `${WEEKDAY[weekdayOf(key)] ?? ''} ${formatShortDate(key)}`;
}

/** "21:05", local time. */
export function timeOf(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** "today", "yesterday", "Fri 28 Nov". */
export function whenOf(key: string, today: string): string {
  if (key === today) return 'today';
  if (key === addDays(today, -1)) return 'yesterday';
  return dayName(key);
}

function mean(ns: readonly number[]): number | undefined {
  return ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : undefined;
}

/** The average mood of each day that has a check-in. */
export function dayAverages(checkins: readonly Checkin[]): Map<string, number> {
  const by = new Map<string, number[]>();
  for (const c of checkins) by.set(c.date, [...(by.get(c.date) ?? []), c.mood]);
  const out = new Map<string, number>();
  for (const [day, moods] of by) out.set(day, mean(moods)!);
  return out;
}

/** The last `days` days ending today, oldest first, each with its average or null. */
export function series(checkins: readonly Checkin[], today: string, days = 30): { date: string; mood: number | null }[] {
  const avg = dayAverages(checkins);
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(today, i - days + 1);
    return { date, mood: avg.get(date) ?? null };
  });
}

/**
 * The average of the day averages of the last 7 days (today included) and of the 7 before, each with
 * the days it rests on. A side with no check-in has no average.
 */
export function weekCompare(checkins: readonly Checkin[], today: string): { last?: number; lastDays: number; before?: number; beforeDays: number } {
  const avg = dayAverages(checkins);
  const side = (from: number, to: number) => {
    const ms: number[] = [];
    for (let i = from; i <= to; i++) {
      const m = avg.get(addDays(today, -i));
      if (m !== undefined) ms.push(m);
    }
    return ms;
  };
  const last = side(0, 6);
  const before = side(7, 13);
  return { last: mean(last), lastDays: last.length, before: mean(before), beforeDays: before.length };
}

/** The feelings he named most, with their counts; ties by the latest named first. */
export function topFeelings(checkins: readonly Checkin[], max = 5): { word: string; count: number }[] {
  const counts = new Map<string, { count: number; at: string }>();
  for (const c of checkins) {
    for (const w of c.feelings ?? []) {
      const was = counts.get(w);
      counts.set(w, { count: (was?.count ?? 0) + 1, at: !was || c.at > was.at ? c.at : was.at });
    }
  }
  return [...counts]
    .sort((a, b) => b[1].count - a[1].count || b[1].at.localeCompare(a[1].at))
    .slice(0, max)
    .map(([word, v]) => ({ word, count: v.count }));
}

/** Days of a side: how many, and the mood they average. */
interface Side {
  days: number;
  mood: number;
}

function sideOf(moods: number[]): Side | undefined {
  const m = mean(moods);
  return m === undefined ? undefined : { days: moods.length, mood: m };
}

const days = (n: number) => (n === 1 ? '1 day' : `${n} days`);
const evenings = (n: number) => (n === 1 ? '1 evening' : `${n} evenings`);

/**
 * What goes with better days: plain sentences from his own numbers, each with its counts. Only with
 * at least 10 days of check-ins, at least 4 days on each side, and a gap of half a step or more.
 * Sleep is 7 hours or more against under 6 (the hours between are left out); a workout day is one
 * with workout minutes or a workout logged; a phone-free evening counts only where it was said either way.
 */
export function patterns(checkins: readonly Checkin[], logs: readonly DayLog[]): string[] {
  const avg = dayAverages(checkins);
  if (avg.size < PATTERN_DAYS_MIN) return [];
  const logOf = new Map(logs.map((l) => [l.date, l]));
  const split = (pick: (l: DayLog) => boolean | undefined) => {
    const yes: number[] = [];
    const no: number[] = [];
    for (const [day, mood] of avg) {
      const l = logOf.get(day);
      const v = l ? pick(l) : undefined;
      if (v === true) yes.push(mood);
      else if (v === false) no.push(mood);
    }
    return { yes: sideOf(yes), no: sideOf(no) };
  };
  const clear = (s: { yes?: Side; no?: Side }): s is { yes: Side; no: Side } =>
    !!s.yes && !!s.no && s.yes.days >= PATTERN_SIDE_MIN && s.no.days >= PATTERN_SIDE_MIN && Math.abs(s.yes.mood - s.no.mood) >= PATTERN_GAP - 1e-9;

  const out: string[] = [];
  const sleep = split((l) => (typeof l.sleepHours !== 'number' ? undefined : l.sleepHours >= 7 ? true : l.sleepHours < 6 ? false : undefined));
  if (clear(sleep)) {
    out.push(`On the ${days(sleep.yes.days)} you slept 7 hours or more, your mood averaged ${one(sleep.yes.mood)}. On the ${days(sleep.no.days)} under 6 hours, ${one(sleep.no.mood)}.`);
  }
  const workout = split((l) => (typeof l.workoutMin === 'number' && l.workoutMin > 0) || !!l.workoutType?.trim());
  if (clear(workout)) {
    out.push(`On the ${days(workout.yes.days)} you worked out, your mood averaged ${one(workout.yes.mood)}. On the ${days(workout.no.days)} without a workout, ${one(workout.no.mood)}.`);
  }
  const phone = split((l) => l.phoneFreeEvening);
  if (clear(phone)) {
    out.push(`On the ${evenings(phone.yes.days)} your phone stayed away, your mood averaged ${one(phone.yes.mood)}. On the ${evenings(phone.no.days)} it did not, ${one(phone.no.mood)}.`);
  }
  return out;
}

/** The words to offer as chips: the common eight, then the ones he used most that are not among them. */
export function chipWords(checkins: readonly Checkin[], extra = 4): string[] {
  const common: readonly string[] = COMMON_FEELINGS;
  const his = topFeelings(checkins, 20)
    .map((f) => f.word)
    .filter((w) => !common.includes(w))
    .slice(0, extra);
  return [...common, ...his];
}

/** One check-in as a line: "21:05, Okay, tired and flat: Short night." */
export function checkinLine(c: Checkin): string {
  const feelings = c.feelings?.length ? `, ${c.feelings.join(', ')}` : '';
  const note = c.note ? `: ${c.note}` : '';
  return `${timeOf(c.at)}, ${moodWord(c.mood)}${feelings}${note}`;
}

/** A few words of a line, cut at a word. */
export function fewWords(text: string, max = 60): string {
  const s = text.trim().replace(/\s+/g, ' ');
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const at = cut.lastIndexOf(' ');
  return `${(at > max / 2 ? cut.slice(0, at) : cut).replace(/[,.;:]$/, '')}...`;
}
