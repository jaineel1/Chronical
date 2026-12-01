/**
 * The weekly review: one Monday-to-Sunday week in numbers, built only from stored rows. Pure: `read.ts`
 * gathers the rows, this counts. The screen, the `look` kind `week` and the digest's `weekLine` all come
 * from here, so they never disagree. No model call.
 *
 * Days after today are not counted (the current week is a week so far). Sections with no data are dropped.
 * "Change one thing" is the daily check with the worst hit rate, stated as a fact, never advice.
 */
import type { DayLog, Nutrition, Routine, RoutineLog, Spend } from '@/data/types';
import { dailyChecks, screenText, CHECK_IDS, type CheckFacts, type CheckId } from '@/features/coach/checks';
import { dayShort } from '@/features/upcoming/when';
import { addDays, weekdayOf } from '@/lib/dates';
import { areaOf } from '@/lib/game/areas';
import { existedOn, isScheduled } from '@/lib/game/daily';
import { sayDo } from '@/lib/game/sayDo';
import { sumNutrition } from '@/lib/nutrition';

/** The Monday of the week `key` is in. */
export function mondayOf(key: string): string {
  return addDays(key, -((weekdayOf(key) + 6) % 7));
}

/** The default week: the last full Monday to Sunday before today. */
export function lastFullWeek(today: string): string {
  return addDays(mondayOf(today), -7);
}

/** "Mon 23 Nov to Sun 29 Nov" */
export function weekLabel(start: string): string {
  return `${dayShort(start)} to ${dayShort(addDays(start, 6))}`;
}

/** How each check reads as a fact: "Weight logged 2 of 7 days". */
export const CHECK_FACT: Record<CheckId, string> = {
  weight: 'Weight logged',
  sleep: 'Sleep logged',
  suppAm: 'Morning supplements taken',
  photo: 'Progress photo taken',
  food: 'Food logged',
  talk: 'Talked to Chronicle',
  suppPm: 'Night supplements taken',
  screen: 'Screen time sent',
  plan: 'Tomorrow planned',
};

export type WeekLog = Pick<DayLog, 'date'> & Partial<Pick<DayLog, 'quests' | 'weightKg' | 'sleepHours' | 'screenMin'>>;

export interface WeekInput {
  /** The Monday. */
  start: string;
  today: string;
  now: Date;
  rolloverHour: number;
  /** False when `settings.excludeMoney`: no money section, no amounts, money routines left out. */
  money: boolean;
  /** What the rows say for each day of the week up to today (`readFacts`). */
  facts: Readonly<Record<string, CheckFacts>>;
  /** Active routines. */
  routines: readonly Routine[];
  /** Routine logs of the week (earlier ones help tell when a routine started). */
  routineLogs: readonly RoutineLog[];
  /** Day logs of this week and the week before. */
  logs: readonly WeekLog[];
  /** Instagram minutes, one reading a day, this week and the week before. */
  instagram: readonly { date: string; value: number }[];
  /** Meals of the week. */
  meals: readonly { date: string; nutrition?: Nutrition }[];
  proteinTarget?: number;
  /** Study minutes by day (from a study tracker), this week. */
  study: readonly { date: string; minutes: number }[];
  spends: readonly Pick<Spend, 'date' | 'amount' | 'kind'>[];
}

export type WeekSectionId = 'checks' | 'routines' | 'promises' | 'body' | 'phone' | 'study' | 'money';

export interface WeekSection {
  id: WeekSectionId;
  title: string;
  lines: string[];
}

export interface CheckRate {
  id: CheckId;
  hit: number;
  /** Days it was due and is done or missed (an open check today is not counted). */
  possible: number;
}

export interface WeekReview {
  start: string;
  end: string;
  label: string;
  /** Days of the week counted (7 for a past week). */
  days: number;
  sections: WeekSection[];
  checks: { hit: number; possible: number; rates: CheckRate[] };
  /** Average weight this week minus the week before, kg, one decimal; undefined without both. */
  weightChange?: number;
  /** "Weight logged 2 of 7 days"; undefined when every check was hit (or none counted). */
  change?: string;
}

const INR = new Intl.NumberFormat('en-IN');
const one = (n: number) => (Math.round(n * 10) / 10).toFixed(1).replace(/\.0$/, '');
const daysWord = (n: number) => (n === 1 ? 'day' : 'days');
const signed = (n: number, unit: string) => `${n > 0 ? '+' : n < 0 ? '-' : '±'}${one(Math.abs(n))} ${unit}`;

function avg(values: readonly number[]): number | undefined {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : undefined;
}

function inRange(date: string, from: string, to: string): boolean {
  return date >= from && date <= to;
}

/** "2 h 10 min a day, 15 min less than the week before" */
function minutesVs(now: number | undefined, before: number | undefined): string | undefined {
  if (now === undefined) return undefined;
  const base = `${screenText(Math.round(now))} a day`;
  if (before === undefined) return base;
  const d = Math.round(now - before);
  if (d === 0) return `${base}, the same as the week before`;
  return `${base}, ${screenText(Math.abs(d))} ${d < 0 ? 'less' : 'more'} than the week before`;
}

export function buildWeek(i: WeekInput): WeekReview {
  const end = addDays(i.start, 6);
  const last = end <= i.today ? end : i.today;
  const days: string[] = [];
  for (let d = i.start; d <= last; d = addDays(d, 1)) days.push(d);
  const prevStart = addDays(i.start, -7);
  const prevEnd = addDays(i.start, -1);
  const sections: WeekSection[] = [];

  // Daily checks: done of due, per check.
  const rates: CheckRate[] = CHECK_IDS.map((id) => ({ id, hit: 0, possible: 0 }));
  for (const d of days) {
    const f = i.facts[d];
    if (!f) continue;
    for (const c of dailyChecks(d, i.now, i.rolloverHour, f)) {
      if (c.state === 'open') continue;
      const r = rates.find((x) => x.id === c.id)!;
      r.possible++;
      if (c.state === 'done') r.hit++;
    }
  }
  const hit = rates.reduce((a, r) => a + r.hit, 0);
  const possible = rates.reduce((a, r) => a + r.possible, 0);
  if (possible) {
    sections.push({
      id: 'checks',
      title: 'Daily checks',
      lines: [`${hit} of ${possible} hit`, ...rates.filter((r) => r.possible).map((r) => `${CHECK_FACT[r.id]} ${r.hit} of ${r.possible} ${daysWord(r.possible)}`)],
    });
  }
  const worst = rates
    .filter((r) => r.possible && r.hit < r.possible)
    .sort((a, b) => a.hit / a.possible - b.hit / b.possible || b.possible - a.possible)[0];
  const change = worst ? `${CHECK_FACT[worst.id]} ${worst.hit} of ${worst.possible} ${daysWord(worst.possible)}` : undefined;

  // Routines: done of scheduled, and the one kept least.
  const shown = (r: Routine) => i.money || areaOf(r) !== 'money';
  const firstLog = new Map<string, string>();
  for (const l of i.routineLogs) if (!firstLog.has(l.routineId) || l.date < firstLog.get(l.routineId)!) firstLog.set(l.routineId, l.date);
  const doneOn = new Set(i.routineLogs.filter((l) => l.done).map((l) => `${l.routineId}|${l.date}`));
  const perRoutine: { name: string; done: number; of: number }[] = [];
  for (const r of i.routines) {
    if (!shown(r)) continue;
    let done = 0;
    let of = 0;
    for (const d of days) {
      if (!isScheduled(r, weekdayOf(d)) || !existedOn(r, d, i.rolloverHour, firstLog.get(r.id))) continue;
      // Today is not over: a routine not done yet today is not a miss.
      const isDone = doneOn.has(`${r.id}|${d}`);
      if (d === i.today && !isDone) continue;
      of++;
      if (isDone) done++;
    }
    if (of) perRoutine.push({ name: r.name.replace(/\s+/g, ' ').trim(), done, of });
  }
  const rDone = perRoutine.reduce((a, r) => a + r.done, 0);
  const rOf = perRoutine.reduce((a, r) => a + r.of, 0);
  if (rOf) {
    const lines = [`${rDone} of ${rOf} done`];
    const least = [...perRoutine].filter((r) => r.done < r.of).sort((a, b) => a.done / a.of - b.done / b.of || b.of - a.of)[0];
    if (least) lines.push(`Least kept: ${least.name}, ${least.done} of ${least.of}`);
    sections.push({ id: 'routines', title: 'Routines', lines });
  }

  // Promises made out loud and kept.
  const said = sayDo(
    i.logs.filter((l) => inRange(l.date, i.start, last)).map((l) => ({ date: l.date, quests: l.quests ?? [] })),
    last,
  ).week;
  if (said.made) sections.push({ id: 'promises', title: 'Promises', lines: [`Kept ${said.kept} of ${said.made}`] });

  // Body: weight (weekly averages), sleep, protein.
  const week = i.logs.filter((l) => inRange(l.date, i.start, last));
  const before = i.logs.filter((l) => inRange(l.date, prevStart, prevEnd));
  const nums = (list: readonly WeekLog[], k: 'weightKg' | 'sleepHours' | 'screenMin') => list.map((l) => l[k]).filter((v): v is number => typeof v === 'number');
  const body: string[] = [];
  const wNow = avg(nums(week, 'weightKg'));
  const wBefore = avg(nums(before, 'weightKg'));
  let weightChange: number | undefined;
  if (wNow !== undefined) {
    if (wBefore !== undefined) weightChange = Math.round((wNow - wBefore) * 10) / 10;
    body.push(`Weight: ${one(wNow)} kg average${weightChange !== undefined ? `, ${signed(weightChange, 'kg')} on the week before` : ''} (${nums(week, 'weightKg').length} ${nums(week, 'weightKg').length === 1 ? 'weigh-in' : 'weigh-ins'})`);
  }
  const sleeps = nums(week, 'sleepHours');
  const sNow = avg(sleeps);
  if (sNow !== undefined) body.push(`Sleep: ${one(sNow)} h a night on ${sleeps.length} ${sleeps.length === 1 ? 'night' : 'nights'}`);
  const proteinDays: number[] = [];
  for (const d of days) {
    const p = sumNutrition(i.meals.filter((m) => m.date === d).map((m) => m.nutrition)).total.proteinG;
    if (typeof p === 'number') proteinDays.push(p);
  }
  const pNow = avg(proteinDays);
  if (pNow !== undefined) {
    const of = i.proteinTarget ? ` against ${INR.format(i.proteinTarget)} g` : '';
    body.push(`Protein: ${INR.format(Math.round(pNow))} g a day${of}, on ${proteinDays.length} ${proteinDays.length === 1 ? 'day' : 'days'} logged`);
  }
  if (body.length) sections.push({ id: 'body', title: 'Body', lines: body });

  // Phone: screen time and Instagram against the week before.
  const phone: string[] = [];
  const screen = minutesVs(avg(nums(week, 'screenMin')), avg(nums(before, 'screenMin')));
  if (screen) phone.push(`Screen time: ${screen}`);
  const insta = minutesVs(
    avg(i.instagram.filter((e) => inRange(e.date, i.start, last)).map((e) => e.value)),
    avg(i.instagram.filter((e) => inRange(e.date, prevStart, prevEnd)).map((e) => e.value)),
  );
  if (insta) phone.push(`Instagram: ${insta}`);
  if (phone.length) sections.push({ id: 'phone', title: 'Phone', lines: phone });

  // Study minutes.
  const studied = i.study.filter((e) => inRange(e.date, i.start, last));
  const studyMin = studied.reduce((a, e) => a + e.minutes, 0);
  if (studyMin > 0) {
    const onDays = new Set(studied.filter((e) => e.minutes > 0).map((e) => e.date)).size;
    sections.push({ id: 'study', title: 'Study', lines: [`${screenText(Math.round(studyMin))} over ${onDays} ${onDays === 1 ? 'day' : 'days'}`] });
  }

  // Money out, only when money is allowed.
  if (i.money) {
    const out = i.spends.filter((s) => s.kind === 'out' && inRange(s.date, i.start, last));
    if (out.length) {
      const total = out.reduce((a, s) => a + s.amount, 0);
      sections.push({ id: 'money', title: 'Money', lines: [`Out: ₹${INR.format(Math.round(total))} in ${out.length} ${out.length === 1 ? 'line' : 'lines'}`] });
    }
  }

  return { start: i.start, end, label: weekLabel(i.start), days: days.length, sections, checks: { hit, possible, rates }, weightChange, change };
}

/** The review as plain text, for `look` and for Claude. */
export function weekText(w: WeekReview): string {
  const head = `Week ${w.label}${w.days < 7 ? ` (so far, ${w.days} ${w.days === 1 ? 'day' : 'days'})` : ''}.`;
  if (!w.sections.length) return `${head}\nNothing logged that week.`;
  const body = w.sections.map((s) => [`${s.title}:`, ...s.lines.map((l) => `- ${l}`)].join('\n'));
  return [head, ...body, ...(w.change ? [`Change one thing: ${w.change}.`] : [])].join('\n');
}

/** One line for the digest: "Week of Mon 23 Nov: checks 41 of 63 hit, weight -0.4 kg on the week before". Empty when there is nothing. */
export function weekLine(w: WeekReview): string {
  const parts: string[] = [];
  if (w.checks.possible) parts.push(`checks ${w.checks.hit} of ${w.checks.possible} hit`);
  if (w.weightChange !== undefined) parts.push(`weight ${signed(w.weightChange, 'kg')} on the week before`);
  return parts.length ? `Week of ${dayShort(w.start)}: ${parts.join(', ')}` : '';
}
