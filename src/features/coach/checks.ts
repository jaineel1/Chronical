/**
 * Daily checks: for one game day, which of the things he asked to be held to are done, open or missed,
 * from stored rows only. Pure: `read.ts` gathers the rows, this decides. No model call anywhere.
 *
 * A check counts as missed only after its time of day: the morning ones at 11:00, food at 15:00, the
 * night ones at the day's rollover (so on the day itself a night check is never missed, only open).
 */
import { daysBetween, toDayKey } from '@/lib/dates';

export const CHECK_IDS = ['weight', 'sleep', 'suppAm', 'photo', 'food', 'talk', 'suppPm', 'screen', 'plan'] as const;
export type CheckId = (typeof CHECK_IDS)[number];
export type CheckState = 'done' | 'open' | 'missed';
export type CheckWhen = 'morning' | 'lunch' | 'night';

/** The row names, in his words. */
export const CHECK_LABEL: Record<CheckId, string> = {
  weight: 'Weight',
  sleep: 'Sleep',
  suppAm: 'Morning supplements',
  photo: 'Progress photo',
  food: 'Food logged',
  talk: 'Talked to Chronicle',
  suppPm: 'Night supplements',
  screen: 'Screen time sent',
  plan: 'Plan for tomorrow',
};

const WHEN: Record<CheckId, CheckWhen> = {
  weight: 'morning',
  sleep: 'morning',
  suppAm: 'morning',
  photo: 'morning',
  food: 'lunch',
  talk: 'night',
  suppPm: 'night',
  screen: 'night',
  plan: 'night',
};

/** Minutes after the day's midnight at which a check of this time counts as missed. */
export const MORNING_DUE = 11 * 60;
export const LUNCH_DUE = 15 * 60;

export function dueMinute(when: CheckWhen, rolloverHour: number): number {
  return when === 'morning' ? MORNING_DUE : when === 'lunch' ? LUNCH_DUE : 24 * 60 + rolloverHour * 60;
}

/** Wall-clock minutes from the midnight that starts calendar day `date` to `now` (past midnight counts on: 01:30 the next day is 1530). */
export function minutesInto(date: string, now: Date): number {
  return daysBetween(date, toDayKey(now)) * 24 * 60 + now.getHours() * 60 + now.getMinutes();
}

function hhmm(min: number): string {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** What the stored rows say for one day. */
export interface CheckFacts {
  weightKg?: number;
  sleepHours?: number;
  /** 'HH:MM' of the night that ended this morning (`DayLog.bedAt`, `DayLog.wakeAt`). */
  bedAt?: string;
  wakeAt?: string;
  screenMin?: number;
  photos: number;
  meals: number;
  /** A line of his in that day's talk. */
  talked: boolean;
  /** Plan blocks or promises on the next day. */
  planned: boolean;
  /** Ticked on the tile or by the console (`DayLog.checks`). */
  ticked?: { suppAm?: boolean; suppPm?: boolean };
  /** Supplement routines' logs for the day, when such routines exist. */
  routines?: { am?: boolean; pm?: boolean };
}

export interface Check {
  id: CheckId;
  label: string;
  state: CheckState;
  when: CheckWhen;
  /** 'HH:MM' after which it is missed (the night ones: the rollover). */
  due: string;
  /** What is stored, when done and there is a number: "72.4 kg". */
  value?: string;
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export function screenText(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

function doneOf(id: CheckId, f: CheckFacts): { done: boolean; value?: string } {
  switch (id) {
    case 'weight':
      return typeof f.weightKg === 'number' ? { done: true, value: `${fmt(f.weightKg)} kg` } : { done: false };
    case 'sleep': {
      const night = f.bedAt && f.wakeAt ? `${f.bedAt} to ${f.wakeAt}` : undefined;
      if (typeof f.sleepHours === 'number') return { done: true, value: night ? `${fmt(f.sleepHours)} h, ${night}` : `${fmt(f.sleepHours)} h` };
      return night ? { done: true, value: night } : { done: false };
    }
    case 'screen':
      return typeof f.screenMin === 'number' ? { done: true, value: screenText(f.screenMin) } : { done: false };
    case 'photo':
      return { done: f.photos > 0 };
    case 'food':
      return f.meals > 0 ? { done: true, value: `${f.meals} logged` } : { done: false };
    case 'talk':
      return { done: f.talked };
    case 'plan':
      return { done: f.planned };
    case 'suppAm':
      return { done: f.ticked?.suppAm === true || f.routines?.am === true };
    case 'suppPm':
      return { done: f.ticked?.suppPm === true || f.routines?.pm === true };
  }
}

/** Every check for game day `date`, as of `now`, in the order of the day. */
export function dailyChecks(date: string, now: Date, rolloverHour: number, facts: CheckFacts): Check[] {
  const at = minutesInto(date, now);
  return CHECK_IDS.map((id) => {
    const when = WHEN[id];
    const due = dueMinute(when, rolloverHour);
    const d = doneOf(id, facts);
    const state: CheckState = d.done ? 'done' : at >= due ? 'missed' : 'open';
    return { id, label: CHECK_LABEL[id], state, when, due: hhmm(due), value: d.value };
  });
}

/** How a row says its state: "Done, 72.4 kg", "By 11:00", "Tonight", "Missed". */
export function stateWords(c: Check): string {
  if (c.state === 'done') return c.value ? `Done, ${c.value}` : 'Done';
  if (c.state === 'missed') return 'Missed';
  return c.when === 'night' ? 'Tonight' : `By ${c.due}`;
}

/** Lower-case names for a sentence: "weight, progress photo". */
export function namesOf(checks: readonly Check[]): string {
  return checks.map((c) => c.label.toLowerCase()).join(', ');
}

/* ------------------------------- supplements ------------------------------- */

/**
 * Which supplement slot a routine stands for: its name holds "supplement" and says morning or night
 * (or its window starts before noon, or from 15:00). A "Supplements" routine that says neither is left
 * out: the tile's own tick covers it rather than guessing.
 */
export function suppSlot(r: { name: string; window?: string }): 'am' | 'pm' | undefined {
  if (!/supplement/i.test(r.name)) return undefined;
  if (/\b(night|pm|evening|bed|bedtime|dinner)\b/i.test(r.name)) return 'pm';
  if (/\b(morning|am|breakfast|wake)\b/i.test(r.name)) return 'am';
  const m = /^\s*(\d{1,2})[:.]?(\d{2})?/.exec(r.window ?? '');
  if (m) {
    const h = Number(m[1]);
    if (h < 12) return 'am';
    if (h >= 15) return 'pm';
  }
  return undefined;
}
