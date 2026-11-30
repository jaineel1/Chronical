/**
 * The path behind him, newest first, down to Day 1: chapters (the game's first day and the last fresh
 * start), then Monday weeks, each with one summary line and its events. Pure: the caller reads the
 * rows and passes them in. Only what stored rows can show: no level history (pillar points are kept
 * as today's numbers only), and only the latest fresh start (the profile keeps one).
 */
import type { Achievement, DatedItem, DayLog, Goal, Milestone, Page, Routine, RoutineLog, Tracker } from '@/data/types';
import { addDays, daysBetween, weekdayOf } from '@/lib/dates';
import { gameDayOf } from '@/lib/game/calendar';
import { isScheduled } from '@/lib/game/daily';
import { countsOn, logSpans } from '@/lib/game/potential';
import { isPromise } from '@/lib/game/quests';
import { sayDo } from '@/lib/game/sayDo';
import type { Badge } from '@/lib/game/achievements';
import { dayShort, weekStart } from '@/features/upcoming/when';
import { withUnit } from '@/features/trackers/lib/format';
import { direction, type Day } from '@/features/trackers/lib/series';
import { isStage } from './ahead';

/** Weeks shown at first, and added by "Show earlier". */
export const WEEKS_PAGE = 8;
/** Lessons from the night's letter shown in one week, at most. */
export const LESSONS_PER_WEEK = 2;

export interface SoFarInput {
  today: string;
  rollover: number;
  /** Profile.startedAt (ISO). */
  startedAt: string;
  freshStartAt?: string;
  dayLogs: readonly Pick<DayLog, 'date' | 'quests' | 'lessonMd' | 'closedAt' | 'sentAt' | 'briefMd' | 'feltLine' | 'weightKg' | 'sleepHours' | 'mood' | 'energy' | 'steps' | 'waterL' | 'screenMin' | 'topWin' | 'workoutType'>[];
  routines: readonly Routine[];
  routineLogs: readonly RoutineLog[];
  badges: readonly Badge[];
  achievements: readonly (Pick<Achievement, 'id' | 'date' | 'text'> & { skill?: string })[];
  trackers: readonly { tracker: Pick<Tracker, 'id' | 'name' | 'unit' | 'better' | 'sum' | 'target' | 'targetFrom'>; days: readonly Day[] }[];
  dated: readonly DatedItem[];
  goals: readonly Goal[];
  milestones: readonly Milestone[];
  pages: readonly Pick<Page, 'id' | 'title' | 'summary' | 'createdAt'>[];
  /** How many calendar weeks to show, newest first. */
  weeks: number;
}

export interface SoFarEvent {
  key: string;
  date: string;
  main: string;
  quiet: string;
  to?: string;
  /** The lesson of a night's letter: set in the letter face. */
  lesson?: boolean;
  /** A tracker's new best: one a week per tracker shows, and several in a week share one node. */
  bestOf?: string;
  bestText?: string;
}

export interface SoFarWeek {
  key: string;
  /** "This week", "Last week", "Week of 9 Nov" */
  label: string;
  from: string;
  to: string;
  /** "5 of 7 days logged, 28 of 35 routines done, 2 of 3 promises kept", or "Nothing logged". */
  summary: string;
  /** Nothing logged and no events: one quiet line. */
  quiet: boolean;
  events: SoFarEvent[];
}

export interface SoFarChapter {
  key: string;
  /** "Chapter 2" */
  title: string;
  /** "since Wed 25 Nov", "20 Oct to 24 Nov" */
  range: string;
  weeks: SoFarWeek[];
}

export interface SoFarView {
  chapters: SoFarChapter[];
  /** Earlier weeks exist beyond what is shown. */
  more: boolean;
  /** The last node, once every week down to Day 1 is shown. */
  begin?: string;
  firstDay: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const dayMonth = (key: string) => dayShort(key).slice(4);
const andList = (parts: readonly string[]) => (parts.length <= 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);

/** A day he wrote something into: numbers, a line, a closed night, a letter. An empty row made on first touch is not. */
export function isLogged(l: SoFarInput['dayLogs'][number]): boolean {
  return !!(
    l.closedAt ||
    l.sentAt ||
    l.briefMd ||
    l.feltLine?.trim() ||
    l.topWin?.trim() ||
    l.workoutType?.trim() ||
    [l.weightKg, l.sleepHours, l.mood, l.energy, l.steps, l.waterL, l.screenMin].some((v) => typeof v === 'number')
  );
}

/** "This week", "Last week", "Week of 9 Nov". */
export function pastWeekLabel(monday: string, today: string): string {
  const back = daysBetween(monday, weekStart(today)) / 7;
  if (back === 0) return 'This week';
  if (back === 1) return 'Last week';
  return `Week of ${dayMonth(monday)}`;
}

/** Each day a tracker beat its best so far, in the direction of `better` (not the first reading). */
export function newBests(days: readonly Day[], better: 'up' | 'down'): { date: string; value: number; was: number }[] {
  const out: { date: string; value: number; was: number }[] = [];
  let best: number | undefined;
  for (const d of days) {
    if (best === undefined) best = d.value;
    else if (better === 'up' ? d.value > best : d.value < best) {
      out.push({ date: d.date, value: d.value, was: best });
      best = d.value;
    }
  }
  return out;
}

/** The first day the target was met: the day's value, or for a sum tracker the running total from `targetFrom`. */
export function targetReachedOn(days: readonly Day[], t: Pick<Tracker, 'better' | 'sum' | 'target' | 'targetFrom'>): string | undefined {
  if (t.target === undefined || !Number.isFinite(t.target) || !days.length) return undefined;
  if (t.sum) {
    let total = 0;
    for (const d of days) {
      if (t.targetFrom && d.date < t.targetFrom) continue;
      total += d.value;
      if (total >= t.target) return d.date;
    }
    return undefined;
  }
  const dir = direction(days, { better: t.better, target: t.target });
  return days.find((d) => (dir === 'up' ? d.value >= t.target! : d.value <= t.target!))?.date;
}

interface Segment {
  chapter: number;
  from: string;
  to: string;
  monday: string;
}

/** Every event behind him, any date. */
function allEvents(input: SoFarInput): SoFarEvent[] {
  const { rollover } = input;
  const out: SoFarEvent[] = [];
  const day = (iso: string) => gameDayOf(iso, rollover);
  for (const b of input.badges) {
    if (b.earned && b.earnedOn) out.push({ key: `b-${b.id}`, date: b.earnedOn, main: `Unlocked: ${b.name}`, quiet: `${dayShort(b.earnedOn)}, ${b.rule.replace(/\.$/, '')}`, to: '/you' });
  }
  for (const a of input.achievements) {
    out.push({ key: `a-${a.id}`, date: a.date, main: a.text, quiet: a.skill ? `${dayShort(a.date)}, ${a.skill}` : dayShort(a.date), to: '/you' });
  }
  for (const { tracker: t, days } of input.trackers) {
    if (t.better && !t.sum) {
      for (const b of newBests(days, t.better)) {
        out.push({ key: `best-${t.id}-${b.date}`, date: b.date, main: `New best: ${t.name} ${withUnit(b.value, t.unit)}`, quiet: `${dayShort(b.date)}, was ${withUnit(b.was, t.unit)}`, to: `/trackers/${t.id}`, bestOf: t.id, bestText: `${t.name} ${withUnit(b.value, t.unit)}` });
      }
    }
    const reached = targetReachedOn(days, t);
    if (reached && t.target !== undefined) {
      out.push({ key: `target-${t.id}`, date: reached, main: `Target reached: ${t.name} ${withUnit(t.target, t.unit)}`, quiet: dayShort(reached), to: `/trackers/${t.id}` });
    }
  }
  for (const i of input.dated) {
    if (!i.doneAt || i.droppedAt || (i.kind !== 'exam' && i.kind !== 'deadline')) continue;
    const on = day(i.doneAt);
    out.push({ key: `dated-${i.id}`, date: on, main: `Done: ${i.text}`, quiet: `${dayShort(on)}, ${i.kind}`, to: '/upcoming' });
  }
  const goals = new Map(input.goals.map((g) => [g.id, g]));
  for (const m of input.milestones) {
    const g = goals.get(m.goalId);
    if (!g || !isStage(m) || !m.doneAt) continue;
    const on = day(m.doneAt);
    out.push({ key: `stage-${m.id}`, date: on, main: `Stage closed: ${m.title}`, quiet: `${dayShort(on)}, ${g.title}`, to: `/edit/goals/${g.id}` });
  }
  for (const g of input.goals) {
    // A goal keeps no closing time of its own: the day it was last written is the day it was closed.
    if (g.status !== 'done') continue;
    const on = day(g.updatedAt);
    out.push({ key: `goal-${g.id}`, date: on, main: `Goal closed: ${g.title}`, quiet: dayShort(on), to: `/edit/goals/${g.id}` });
  }
  for (const p of input.pages) {
    const on = day(p.createdAt);
    out.push({ key: `page-${p.id}`, date: on, main: `Wrote: ${p.title}`, quiet: `${dayShort(on)}, in the notebook`, to: `/notebook/${p.id}` });
  }
  return out;
}

/** Routines done and due on the days of a stretch; today counts only what is done, so it never drops during the day. */
function routineCount(input: SoFarInput, from: string, to: string, spans: ReturnType<typeof logSpans>, done: Set<string>): { done: number; due: number } {
  let n = 0;
  let due = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const wd = weekdayOf(d);
    for (const r of input.routines) {
      const span = spans.get(r.id);
      if (!isScheduled(r, wd) || !countsOn(r, d, input.rollover, span?.first, span?.last)) continue;
      const did = done.has(`${r.id}|${d}`);
      if (d === input.today && !did) continue;
      due++;
      if (did) n++;
    }
  }
  return { done: n, due };
}

/** The path behind him. */
export function buildSoFar(input: SoFarInput): SoFarView {
  const { today } = input;
  const firstDay = gameDayOf(input.startedAt, input.rollover);
  const begin = `Day 1, ${dayShort(firstDay)}: the game began.`;
  if (firstDay > today) return { chapters: [], more: false, begin, firstDay };
  const freshRaw = input.freshStartAt ? gameDayOf(input.freshStartAt, input.rollover) : undefined;
  const fresh = freshRaw && freshRaw > firstDay && freshRaw <= today ? freshRaw : undefined;

  // Calendar weeks newest first, cut at the fresh start and at Day 1.
  const mondays: string[] = [];
  for (let m = weekStart(today); m >= weekStart(firstDay); m = addDays(m, -7)) mondays.push(m);
  const shownWeeks = mondays.slice(0, Math.max(1, input.weeks));
  const segments: Segment[] = [];
  for (const monday of shownWeeks) {
    const from = monday < firstDay ? firstDay : monday;
    const to = addDays(monday, 6) > today ? today : addDays(monday, 6);
    if (fresh && fresh > from && fresh <= to) {
      segments.push({ chapter: 2, from: fresh, to, monday });
      segments.push({ chapter: 1, from, to: addDays(fresh, -1), monday });
    } else segments.push({ chapter: fresh && from >= fresh ? 2 : 1, from, to, monday });
  }

  const events = allEvents(input);
  const spans = logSpans(input.routineLogs);
  const done = new Set(input.routineLogs.filter((l) => l.done).map((l) => `${l.routineId}|${l.date}`));

  const weekOf = (s: Segment): SoFarWeek => {
    const span = daysBetween(s.from, s.to) + 1;
    const inside = input.dayLogs.filter((l) => l.date >= s.from && l.date <= s.to);
    const logged = inside.filter(isLogged).length;
    // Promises kept: sayDo's rule (today's count once kept), over this stretch only.
    const promiseLogs = inside.map((l) => ({ date: l.date, quests: (l.quests ?? []).filter((q) => isPromise(q)) }));
    const said = sayDo(promiseLogs, s.to < today ? s.to : today).week;
    const routines = routineCount(input, s.from, s.to, spans, done);

    const evs = events.filter((e) => e.date >= s.from && e.date <= s.to);
    const lessons = inside
      .filter((l) => l.lessonMd?.trim())
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, LESSONS_PER_WEEK)
      .map((l): SoFarEvent => ({ key: `lesson-${l.date}`, date: l.date, main: l.lessonMd!.trim(), quiet: `${dayShort(l.date)}, the night's lesson`, lesson: true }));
    // A tracker's bests in one week: only the last one shows.
    const lastBest = new Map<string, SoFarEvent>();
    for (const e of evs) {
      if (!e.bestOf) continue;
      const had = lastBest.get(e.bestOf);
      if (!had || e.date > had.date) lastBest.set(e.bestOf, e);
    }
    const bests = [...lastBest.values()].sort((a, b) => b.date.localeCompare(a.date));
    const merged: SoFarEvent[] =
      bests.length > 1
        ? [
            {
              key: `bests-${s.from}`,
              date: bests[0]!.date,
              main: `New bests: ${andList(bests.map((b) => b.bestText!))}`,
              quiet: `${bests.length} trackers, the last on ${dayShort(bests[0]!.date)}`,
              to: '/trackers',
            },
          ]
        : bests;
    const list = [...merged, ...evs.filter((e) => !e.bestOf), ...lessons].sort((a, b) => b.date.localeCompare(a.date));

    const parts: string[] = [`${logged} of ${plural(span, 'day')} logged`];
    if (routines.due) parts.push(`${routines.done} of ${routines.due} routines done`);
    if (said.made) parts.push(`${said.kept} of ${plural(said.made, 'promise')} kept`);
    const quiet = !logged && !list.length && !routines.done && !said.made;
    return {
      key: `${s.chapter}-${s.monday}`,
      label: pastWeekLabel(s.monday, today),
      from: s.from,
      to: s.to,
      summary: quiet ? 'Nothing logged' : parts.join(', '),
      quiet,
      events: list,
    };
  };

  const chapters: SoFarChapter[] = [];
  for (const s of segments) {
    let c = chapters[chapters.length - 1];
    if (!c || c.key !== `c${s.chapter}`) {
      const range =
        s.chapter === 2 ? `since ${dayShort(fresh!)}` : fresh ? `${dayMonth(firstDay)} to ${dayMonth(addDays(fresh, -1))}` : `since ${dayShort(firstDay)}`;
      c = { key: `c${s.chapter}`, title: `Chapter ${s.chapter}`, range, weeks: [] };
      chapters.push(c);
    }
    c.weeks.push(weekOf(s));
  }
  const more = mondays.length > shownWeeks.length;
  return { chapters, more, begin: more ? undefined : begin, firstDay };
}
