/**
 * Read-only queries for the voice console: plain async readers for what a prompt or a command needs
 * at the moment it runs, and live hooks for the panels.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/data/db';
import { readPartPrompt } from '@/features/console/parts';
import { dayLogRepo, routineLogRepo, routineRepo, timetableRepo } from '@/data/repo';
import { PILLAR_LABEL, type DayLog, type Person, type PlanBlock, type Routine, type RoutineLog, type Skill, type TimetableEntry } from '@/data/types';
import { daysText } from '@/features/editors/lib/routines';
import { TALK_NOTE_TITLE, parseTalk, parseTalkAll, unfiledJots, type CarriedJots } from '@/lib/prompt/talk';
import { DEFAULT_ROLLOVER_HOUR, addDays, daysBetween, formatShortDate, weekdayOf } from '@/lib/dates';
import { areaById, coverage, isAreaId, notNow } from '@/lib/game/areas';
import { CAPACITY_DAYS, capacity, capacityBlock } from '@/lib/game/capacity';
import { clockTime, gameDayOf } from '@/lib/game/calendar';
import { sayDo, sayDoLine } from '@/lib/game/sayDo';
import { isScheduled, routineTarget } from '@/lib/game/daily';
import { levelFromPoints } from '@/lib/game/level';
import { countsOn, logSpans, potential, type PotentialRow } from '@/lib/game/potential';
import { streakFromLogs } from '@/lib/game/streaks';
import type { ConsoleExtras } from '@/lib/prompt/console';
import { buildTimeline, gameMinute, nowAndNext, parseTime, parseWindow, type TimelineBlock } from '@/lib/schedule/schedule';

/**
 * A clock minute placed on the game day: from midnight up to the rollover hour it is the day's tail,
 * after 24:00 (01:30 is 25:30 when the day rolls over at 04:00), so it compares with `gameMinute`. An
 * end exactly at the rollover (or at 00:00) closes the day, so it is in the tail too.
 */
export function dayMinute(clock: number, rolloverHour: number, end = false): number {
  const edge = rolloverHour * 60;
  return clock < edge || (end && clock === edge) ? clock + 24 * 60 : clock;
}

export function readPeople(): Promise<Person[]> {
  return db.people.toArray();
}

export function readSkills(): Promise<Skill[]> {
  return db.skills.orderBy('sortOrder').toArray();
}

export interface PotentialView {
  rows: PotentialRow[];
  /** "Mind/Calm 2.1", lowest first. */
  weakest: string[];
  strongest: string[];
}

/** Both projection lines for every pillar, and the sub-stats at either end. */
export async function readPotential(date: string): Promise<PotentialView> {
  const [profile, pillars, subs, routines, logs, routineLogs] = await Promise.all([
    db.profile.get('me'),
    db.pillarState.toArray(),
    db.subStatState.toArray(),
    // Archived ones too: they count on the days they were still part of the game.
    db.routines.toArray(),
    dayLogRepo.recent(30, date),
    db.routineLogs.where('date').belowOrEqual(date).toArray(),
  ]);
  const rollover = profile?.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const rows = potential({
    pillars: Object.fromEntries(pillars.map((p) => [p.pillar, p])),
    routines,
    logs,
    today: date,
    startedOn: profile ? gameDayOf(profile.startedAt, rollover) : undefined,
    routineLogs,
    rolloverHour: rollover,
  });
  const ranked = [...subs].sort((a, b) => a.points - b.points);
  const say = (s: (typeof subs)[number]) => `${PILLAR_LABEL[s.pillar]}/${s.name} ${levelFromPoints(s.points).toFixed(1)}`;
  return { rows, weakest: ranked.slice(0, 3).map(say), strongest: ranked.slice(-2).reverse().map(say) };
}

function blockName(b: TimelineBlock): string {
  return b.room ? `${b.title}, ${b.room}` : b.title;
}

export interface NowView {
  nowLine?: string;
  nextLine?: string;
  schedule: string[];
}

/** What is on now and next, in the Now strip's words, and the day's blocks one a line. */
export function describeNow(timeline: readonly TimelineBlock[], minute: number): NowView {
  const { now, next, freeUntil } = nowAndNext(timeline, minute);
  const nowLine = now ? `Now: ${blockName(now)}, until ${now.end}` : freeUntil ? `Free until ${freeUntil}` : timeline.length ? 'Done for today.' : undefined;
  return {
    nowLine,
    nextLine: next ? `Next: ${blockName(next)}, ${next.start}` : undefined,
    schedule: timeline.map((b) => `${b.start}-${b.end} ${blockName(b)} (${b.kind}${b.done ? ', done' : ''})`),
  };
}

/** How much of the last few days' talks rides along in the prompt. */
export const TALK_DAYS = 3;
export const TALK_TAIL_TURNS = 8;
export const TALK_TURN_CHARS = 400;
/** How far back an unkept promise is still brought up. */
export const OVERDUE_DAYS = 14;

function clip(text: string, max: number): string {
  const s = text.replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** The fixed slots (classes, labs, breaks) of a day, one a line. */
function timetableLines(entries: readonly TimetableEntry[], date: string): string[] {
  return buildTimeline({ date, weekday: weekdayOf(date), entries, routines: [] }).map((b) => `${b.start}-${b.end} ${blockName(b)} (${b.kind})`);
}

/** How many days back "is it holding" looks. */
export const HOLDING_DAYS = 14;

/** Due days done in the last two weeks before today, or since the routine was added when that is later. */
export function holding(
  r: Pick<Routine, 'days' | 'createdAt'>,
  own: readonly Pick<RoutineLog, 'date' | 'done'>[],
  date: string,
  rolloverHour: number,
): { done: number; due: number; since?: string } {
  const window = addDays(date, -HOLDING_DAYS);
  const added = r.createdAt ? gameDayOf(r.createdAt, rolloverHour) : window;
  const from = added > window ? added : window;
  const doneOn = new Set(own.filter((l) => l.done).map((l) => l.date));
  let due = 0;
  let done = 0;
  for (let d = from; d < date; d = addDays(d, 1)) {
    if (!isScheduled(r, weekdayOf(d))) continue;
    due++;
    if (doneOn.has(d)) done++;
  }
  return { done, due, ...(added > window ? { since: added } : {}) };
}

export interface ConsoleExtrasOptions {
  /** The answer will be read aloud: the prompt asks for a short one. */
  spoken?: boolean;
}

/** Everything the console prompt says about this moment, read at the moment of asking. */
export async function readConsoleExtras(
  date: string,
  now: Date,
  pending: string[],
  canAct: boolean,
  opts: ConsoleExtrasOptions = {},
): Promise<ConsoleExtras & { questDate?: string }> {
  const tomorrow = addDays(date, 1);
  const [profile, allRoutines, todayLogs, allLogs, entries, today, brief, people, skills, pot, goals, milestones, near, talkNotes, datedToday] = await Promise.all([
    db.profile.get('me'),
    db.routines.toArray(),
    routineLogRepo.forDate(date),
    db.routineLogs.toArray(),
    timetableRepo.list(),
    dayLogRepo.get(date),
    dayLogRepo.latestWithBrief(),
    readPeople(),
    readSkills(),
    readPotential(date),
    db.goals.toArray(),
    db.milestones.toArray(),
    db.dayLogs.where('date').between(addDays(date, -OVERDUE_DAYS), addDays(date, 7), true, true).toArray(),
    db.notes.where('date').between(addDays(date, -TALK_DAYS), date, true, true).toArray(),
    db.dated.where('date').equals(date).toArray(),
  ]);
  const [webNodes, planLogs] = await Promise.all([
    db.webNodes.toArray(),
    db.dayLogs.where('date').between(addDays(date, -CAPACITY_DAYS), addDays(date, -1), true, true).toArray(),
  ]);
  const snoozed = notNow(webNodes, date);
  const storedArea = (a: unknown) => (isAreaId(a) ? areaById(a).label : undefined);
  const routines = allRoutines.filter((r) => !r.archived).sort((a, b) => a.sortOrder - b.sortOrder);
  const rollover = profile?.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const weekday = weekdayOf(date);
  const minute = gameMinute(now, rollover);
  const done = new Set(todayLogs.filter((l) => l.done).map((l) => l.routineId));
  const timeline = buildTimeline({ date, weekday, entries, routines, plan: today?.plan ?? [], dated: datedToday });
  const activeGoals = goals.filter((g) => g.status === 'active');
  const goalTitle = new Map(goals.map((g) => [g.id, g.title]));

  // Promises: open today, coming up, and the ones from the last two weeks still not done.
  const promises: NonNullable<ConsoleExtras['promises']> = { today: [], overdue: [], ahead: [] };
  for (const log of [...near].sort((a, b) => a.date.localeCompare(b.date))) {
    for (const q of log.quests) {
      if (q.by !== 'talk') continue;
      if (log.date === date) promises.today.push({ text: q.text, done: q.done });
      else if (log.date > date) {
        if (!q.done) promises.ahead.push({ text: q.text, date: log.date });
      } else if (!q.done) promises.overdue.push({ text: q.text, date: log.date, daysLate: daysBetween(log.date, date) });
    }
  }

  // The talks of the last days, newest last, each cut to its tail.
  const isTalk = (n: { kind: string; text: string }) => n.kind === 'rant' && n.text.startsWith(TALK_NOTE_TITLE);
  const talks: NonNullable<ConsoleExtras['talks']> = [];
  for (const n of talkNotes.filter(isTalk).sort((a, b) => a.date.localeCompare(b.date))) {
    if (n.date === date) continue;
    const turns = parseTalk(n.text);
    talks.push({ date: n.date, total: turns.length, turns: turns.slice(-TALK_TAIL_TURNS).map((t) => ({ who: t.who, text: clip(t.text, TALK_TURN_CHARS) })) });
  }
  const todayTalk = talkNotes.find((n) => n.date === date && isTalk(n));
  // A jotted line was kept without asking Claude: it does not make a talk.
  const saidToday = todayTalk ? parseTalk(todayTalk.text).filter((t) => t.who === 'you' && !t.jot).length : 0;

  // Archived routines count too: what he did under the old game is evidence of what he does.
  const done28 = capacityBlock(capacity({ today: date, logs: planLogs, routines: allRoutines, routineLogs: allLogs, entries, rolloverHour: rollover }));

  const freshStartAt = profile?.freshStartAt;
  const retiredRoutines = allRoutines.filter((r) => r.archived).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const retiredGoals = goals.filter((g) => g.status !== 'active').sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.title.localeCompare(b.title));

  return {
    clock: clockTime(now),
    ...describeNow(timeline, minute),
    routines: routines
      .filter((r) => isScheduled(r, weekday))
      .map((r) => ({ name: r.name, target: routineTarget(r), weight: r.weight, done: done.has(r.id), streak: streakFromLogs(r, allLogs, date, { todayPending: true }) })),
    quests: (brief?.quests ?? []).filter((q) => q.by !== 'talk').map((q) => ({ text: q.text, done: q.done })),
    questDate: brief?.date,
    routineNames: routines.map((r) => r.name),
    peopleNames: people.map((p) => p.name),
    skillNames: skills.map((s) => s.name),
    potential: pot.rows,
    weakest: pot.weakest,
    strongest: pot.strongest,
    pending,
    canAct,
    spoken: opts.spoken === true,
    firstTalkToday: saidToday <= 1,
    setup: routines.length === 0 && activeGoals.length === 0,
    excludeMoney: profile?.settings.excludeMoney === true,
    guide: profile?.guide ?? null,
    parts: await readPartPrompt({ date, now }),
    allRoutines: routines.map((r) => {
      const own = allLogs.filter((l) => l.routineId === r.id);
      const last = own.filter((l) => l.done && l.date < date).reduce<string | undefined>((m, l) => (!m || l.date > m ? l.date : m), undefined);
      return {
        id: r.id,
        name: r.name,
        target: routineTarget(r),
        weight: r.weight,
        days: daysText(r.days),
        window: r.window,
        streak: streakFromLogs(r, own, date, { todayPending: true }),
        dueToday: isScheduled(r, weekday),
        doneToday: done.has(r.id),
        windowOver: (() => {
          const w = parseWindow(r.window);
          return w ? w.end <= minute : false;
        })(),
        lastDone: last,
        record: holding(r, own, date, rollover),
        goal: r.goalId ? goalTitle.get(r.goalId) : undefined,
        area: storedArea(r.area),
      };
    }),
    goals: activeGoals.map((g) => ({
      id: g.id,
      title: g.title,
      pillar: g.pillar,
      why: g.why,
      targetDate: g.targetDate,
      daysLeft: g.targetDate ? daysBetween(date, g.targetDate) : undefined,
      milestones: milestones
        .filter((m) => m.goalId === g.id)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map((m) => {
          const progress = typeof m.current === 'number' && typeof m.target === 'number' ? ` ${m.current} of ${m.target}${m.unit ? ` ${m.unit}` : ''}` : '';
          if (m.from) return `${m.doneAt ? '[x]' : '[ ]'} stage: ${m.title}${progress}, ${m.from} to ${m.dueDate ?? '?'}`;
          return `${m.doneAt ? '[x]' : '[ ]'} ${m.title}${progress}${m.dueDate ? `, due ${m.dueDate}` : ''}`;
        }),
      area: storedArea(g.area),
    })),
    areas: coverage(goals, allRoutines).map((c) => ({
      id: c.area.id,
      label: c.area.label,
      scope: c.area.scope,
      goals: c.goals.length,
      routines: c.routines.length,
      notNowUntil: snoozed.get(c.area.id),
    })),
    promises,
    // The last two weeks of promises: both weeks fall inside the 14 days `near` reads back.
    sayDo: sayDoLine(sayDo(near, date)),
    capacity: done28,
    planToday: (today?.plan ?? []).map((b) => {
      const s = dayMinute(parseTime(b.start) ?? 0, rollover);
      const e = dayMinute(parseTime(b.end) ?? 0, rollover, true);
      return { start: b.start, end: b.end, text: b.text, done: b.done === true, when: e <= minute ? 'over' : s <= minute ? 'now' : 'ahead' };
    }),
    planTomorrow: ((near.find((l) => l.date === tomorrow)?.plan ?? []) as PlanBlock[]).map((b) => `${b.start}-${b.end} ${b.text}`),
    timetableToday: timetableLines(entries, date),
    timetableTomorrow: timetableLines(entries, tomorrow),
    talks,
    retired:
      retiredRoutines.length || retiredGoals.length
        ? { routines: retiredRoutines.map((r) => r.name), goals: retiredGoals.map((g) => `${g.title} (${g.status === 'done' ? 'done' : 'parked'})`), freshStartAt }
        : undefined,
    retiredIds: [...retiredRoutines.map((r) => r.id), ...retiredGoals.map((g) => g.id)],
    stateOfMeBeforeFreshStart: !!freshStartAt && !!profile?.stateOfMeMd?.trim() && (!profile.stateOfMeAt || profile.stateOfMeAt < freshStartAt) ? freshStartAt : undefined,
  };
}

/** How far back unfiled jots are carried into a new day. */
export const CARRY_DAYS = 3;

/**
 * Lines jotted on earlier days and never filed, oldest day first. Walks back from yesterday and stops at
 * the first day Claude answered on: jots before that answer were filed, and earlier days' unfiled jots
 * were carried into it.
 */
export async function readCarriedJots(date: string): Promise<CarriedJots[]> {
  const notes = await db.notes.where('date').between(addDays(date, -CARRY_DAYS), addDays(date, -1), true, true).toArray();
  const out: CarriedJots[] = [];
  for (let i = 1; i <= CARRY_DAYS; i++) {
    const day = addDays(date, -i);
    const note = notes.find((n) => n.date === day && n.kind === 'rant' && n.text.startsWith(TALK_NOTE_TITLE));
    if (!note) continue;
    const lines = unfiledJots(parseTalk(note.text)).map((t) => clip(t.text, TALK_TURN_CHARS));
    if (lines.length) out.unshift({ date: day, label: formatShortDate(day), lines });
    if (parseTalkAll(note.text).some((t) => t.who === 'gm')) break;
  }
  return out;
}

export function useCarriedJots(date: string): CarriedJots[] | undefined {
  return useLiveQuery(() => readCarriedJots(date), [date]);
}

export function usePotential(date: string): PotentialView | undefined {
  return useLiveQuery(() => readPotential(date), [date]);
}

export interface DayPoint {
  date: string;
  log?: DayLog;
  /** Share of that day's scheduled routines done, 0..1; missing when none were scheduled. */
  routines?: number;
}

/** The last `days` game days ending today, oldest first, for the trend lines. */
export function readRecentDays(date: string, days = 14): Promise<DayPoint[]> {
  return (async () => {
    const from = addDays(date, -(days - 1));
    const [profile, logs, routines, routineLogs] = await Promise.all([
      db.profile.get('me'),
      db.dayLogs.where('date').between(from, date, true, true).toArray(),
      db.routines.toArray(),
      db.routineLogs.toArray(),
    ]);
    const rollover = profile?.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
    const spans = logSpans(routineLogs);
    const byDate = new Map(logs.map((l) => [l.date, l]));
    return Array.from({ length: days }, (_, i) => {
      const d = addDays(from, i);
      // Each day counts the routines that were part of the game that day: one created later or
      // archived since neither adds a miss nor drops a done.
      const scheduled = routines.filter((r) => {
        const span = spans.get(r.id);
        return isScheduled(r, weekdayOf(d)) && countsOn(r, d, rollover, span?.first, span?.last);
      });
      const doneIds = new Set(routineLogs.filter((l) => l.date === d && l.done).map((l) => l.routineId));
      return { date: d, log: byDate.get(d), routines: scheduled.length ? scheduled.filter((r) => doneIds.has(r.id)).length / scheduled.length : undefined };
    });
  })();
}

export function useRecentDays(date: string, days = 14): DayPoint[] | undefined {
  return useLiveQuery(() => readRecentDays(date, days), [date, days]);
}

/** The titles in the books, lower-cased, for "Add to my books". */
export function useBookTitles(): Set<string> | undefined {
  return useLiveQuery(async () => new Set((await db.books.toArray()).map((b) => b.title.trim().toLowerCase().replace(/\s+/g, ' '))), []);
}
