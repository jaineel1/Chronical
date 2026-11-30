/**
 * The path ahead, as rows for the Journey screen and its home tile: today, the stages running now,
 * then every dated checkpoint in date order (one node a day, a month label when the month changes),
 * then the active goals that have no date yet. Pure: the caller reads the rows and passes them in.
 * Nothing here invents a date: a thing without one is either left out or listed as undated.
 */
import { isOpen } from '@/data/datedRepo';
import type { DatedItem, Goal, Milestone, Pillar, Tracker } from '@/data/types';
import { daysBetween } from '@/lib/dates';
import { dayShort, hoursText, monthLabel } from '@/features/upcoming/when';
import { paceShort, untilLabel, withUnit } from '@/features/trackers/lib/format';
import type { Pace } from '@/features/trackers/lib/series';
import { findByName } from '@/features/trackers/lib/load';

/** At most this many undated goals are listed. */
export const UNDATED_MAX = 5;

export interface AheadTracker {
  tracker: Pick<Tracker, 'id' | 'name' | 'unit' | 'target' | 'targetDate' | 'archivedAt'>;
  pace: Pace;
}

export interface AheadInput {
  today: string;
  goals: readonly Goal[];
  milestones: readonly Milestone[];
  /** Every dated item; done and dropped ones are skipped here. */
  dated: readonly DatedItem[];
  /** Today's promises (said to Claude, due today). */
  promises: readonly { text: string; done: boolean }[];
  trackers: readonly AheadTracker[];
}

/** Where a row leads. */
export type AheadLink = { to: string };

export interface RunningStage {
  key: string;
  goalId: string;
  program: string;
  pillar: Pillar;
  /** 1-based place among the program's stages, and how many it has. */
  index: number;
  count: number;
  stage: string;
  focus?: string;
  /** Day of the stage today (1 on its first day) and its length, when it has an end. */
  day: number;
  days?: number;
  /** Days until its end (0 on the last day), when it has one and it is not past. */
  left?: number;
  /** Days since it ended, when it is past its end and not closed. */
  overdue?: number;
  end?: string;
  /** "Stage 3 of 3: Send and track" */
  title: string;
  /** "day 4 of 9, 5 days left", or "ended 2 days ago, not closed" */
  progress: string;
  trackerId?: string;
  pace?: string;
}

export interface AheadEntry {
  key: string;
  main: string;
  quiet?: string;
  to?: string;
  /** Shown in `bad` (with its words). */
  bad?: boolean;
}

export type AheadRow =
  | { kind: 'month'; key: string; label: string; first: string; tint?: Pillar }
  | { kind: 'day'; key: string; date: string; label: string; when: string; entries: AheadEntry[]; tint?: Pillar };

export interface AheadToday {
  date: string;
  /** "Today, Thu 26 Nov" */
  label: string;
  /** "Due today: Call with the dental clinic and 1 promise", or "Nothing due today" */
  owed: string;
  /** "1 late: Send two references to the cafe owner" */
  late?: string;
}

export interface AheadView {
  today: AheadToday;
  running: RunningStage[];
  rows: AheadRow[];
  undated: { goalId: string; title: string; pillar: Pillar }[];
  /** The first checkpoint after today, for the home tile. */
  next?: { main: string; when: string };
  /** Nothing running, nothing dated, nothing undated. */
  empty: boolean;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function isStage(m: Pick<Milestone, 'from'>): boolean {
  return typeof m.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(m.from);
}

/** A program's stages in the order they run. */
export function stagesOf(goalId: string, milestones: readonly Milestone[]): Milestone[] {
  return milestones.filter((m) => m.goalId === goalId && isStage(m)).sort((a, b) => a.from!.localeCompare(b.from!) || a.createdAt.localeCompare(b.createdAt));
}

/** "a, b and c" */
function andList(parts: readonly string[]): string {
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

function goalLink(id: string): string {
  return `/edit/goals/${id}`;
}

/** The tracker a goal names, when the name resolves to exactly one. */
function trackerFor(goal: Goal, trackers: readonly AheadTracker[]): AheadTracker | undefined {
  if (!goal.tracker?.trim()) return undefined;
  const m = findByName(trackers, (t) => t.tracker.name, goal.tracker);
  return m.kind === 'one' ? m.item : undefined;
}

/** The stage of a program that is on now: the first not closed that has begun. */
export function currentStage(stages: readonly Milestone[], today: string): Milestone | undefined {
  return stages.find((s) => !s.doneAt && s.from! <= today);
}

function runningStage(goal: Goal, stages: readonly Milestone[], stage: Milestone, today: string, trackers: readonly AheadTracker[]): RunningStage {
  const index = stages.indexOf(stage) + 1;
  const day = daysBetween(stage.from!, today) + 1;
  const end = stage.dueDate && stage.dueDate >= stage.from! ? stage.dueDate : undefined;
  const days = end ? daysBetween(stage.from!, end) + 1 : undefined;
  const toEnd = end ? daysBetween(today, end) : undefined;
  const overdue = toEnd !== undefined && toEnd < 0 ? -toEnd : undefined;
  const left = toEnd !== undefined && toEnd >= 0 ? toEnd : undefined;
  let progress: string;
  if (overdue !== undefined) progress = `ended ${overdue === 1 ? '1 day ago' : `${overdue} days ago`}, not closed`;
  else if (days !== undefined && left !== undefined) progress = `day ${day} of ${days}, ${left === 0 ? 'last day' : `${plural(left, 'day')} left`}`;
  else progress = `day ${day}, no end date`;
  const t = trackerFor(goal, trackers);
  return {
    key: stage.id,
    goalId: goal.id,
    program: goal.title,
    pillar: goal.pillar,
    index,
    count: stages.length,
    stage: stage.title,
    focus: stage.focus?.trim() || undefined,
    day,
    days,
    left,
    overdue,
    end,
    title: `Stage ${index} of ${stages.length}: ${stage.title}`,
    progress,
    trackerId: t?.tracker.id,
    pace: t ? paceShort(t.pace, t.tracker.unit) : undefined,
  };
}

interface Dated {
  date: string;
  order: number;
  entry: AheadEntry;
}

/** The path ahead. */
export function buildAhead(input: AheadInput): AheadView {
  const { today } = input;
  const goals = input.goals.filter((g) => g.status === 'active');
  const activeIds = new Set(goals.map((g) => g.id));

  // Today: what is owed today, and what is already late.
  const open = input.dated.filter(isOpen);
  const dueToday = open.filter((i) => i.date === today);
  const promises = input.promises.filter((p) => !p.done);
  const owedParts = [...dueToday.map((i) => i.text)];
  if (promises.length) owedParts.push(plural(promises.length, 'promise'));
  const late = open.filter((i) => i.date < today);
  const todayRow: AheadToday = {
    date: today,
    label: `Today, ${dayShort(today)}`,
    owed: owedParts.length ? `Due today: ${andList(owedParts)}` : 'Nothing due today',
    late: late.length ? `${late.length} late: ${andList(late.slice(0, 2).map((i) => i.text))}${late.length > 2 ? ` and ${late.length - 2} more` : ''}` : undefined,
  };

  // Programs: the running stage of each, and every stage start and end still ahead.
  const running: RunningStage[] = [];
  const points: Dated[] = [];
  const put = (date: string, order: number, entry: AheadEntry) => {
    if (date > today) points.push({ date, order, entry });
  };
  for (const goal of goals) {
    const stages = stagesOf(goal.id, input.milestones);
    if (!stages.length) continue;
    const now = currentStage(stages, today);
    if (now) running.push(runningStage(goal, stages, now, today, input.trackers));
    for (const [i, s] of stages.entries()) {
      if (s.doneAt) continue;
      const n = i + 1;
      put(s.from!, 1, { key: `${s.id}-from`, main: `Stage ${n} begins: ${s.title}`, quiet: goal.title, to: goalLink(goal.id) });
      if (s.dueDate && s.dueDate >= s.from!) put(s.dueDate, 2, { key: `${s.id}-end`, main: `Stage ${n} ends: ${s.title}`, quiet: goal.title, to: goalLink(goal.id) });
    }
  }
  running.sort((a, b) => (a.end ?? '9999').localeCompare(b.end ?? '9999') || a.program.localeCompare(b.program));

  // Open dated items after today.
  for (const i of open) {
    // The kind, unless the text already says it ("Phone bill").
    const bits: string[] = i.text.toLowerCase().includes(i.kind) ? [] : [i.kind];
    if (i.time) bits.push(i.time);
    if (i.hoursLeft) bits.push(`${hoursText(i.hoursLeft)} left`);
    if (i.person) bits.push(`with ${i.person}`);
    put(i.date, 0, { key: i.id, main: i.text, quiet: bits.join(', ') || undefined, to: '/upcoming' });
  }

  // Milestones of active goals with a due date that are not stages and not done.
  const goalById = new Map(goals.map((g) => [g.id, g]));
  for (const m of input.milestones) {
    if (isStage(m) || m.doneAt || !m.dueDate || !activeIds.has(m.goalId)) continue;
    const g = goalById.get(m.goalId)!;
    put(m.dueDate, 3, { key: m.id, main: m.title, quiet: g.title, to: goalLink(g.id) });
  }

  // Goals' target dates.
  for (const g of goals) {
    if (g.targetDate) put(g.targetDate, 4, { key: `${g.id}-target`, main: `Goal: ${g.title}`, quiet: g.why?.trim() || undefined, to: goalLink(g.id) });
  }

  // Tracker targets with a date, unless already reached.
  for (const t of input.trackers) {
    const tr = t.tracker;
    if (tr.archivedAt || tr.target === undefined || !tr.targetDate || t.pace.kind === 'reached') continue;
    put(tr.targetDate, 5, { key: `${tr.id}-target`, main: `${tr.name} ${withUnit(tr.target, tr.unit)}`, quiet: paceShort(t.pace, tr.unit), to: `/trackers/${tr.id}` });
  }

  // One node a day, a month label when the month changes.
  points.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
  const rows: AheadRow[] = [];
  const ends = running.filter((r) => r.end && r.overdue === undefined);
  const tintAt = (date: string): Pillar | undefined => ends.find((r) => r.end! >= date)?.pillar;
  let month = today.slice(0, 7);
  for (const p of points) {
    const last = rows[rows.length - 1];
    if (last?.kind === 'day' && last.date === p.date) {
      last.entries.push(p.entry);
      continue;
    }
    if (p.date.slice(0, 7) !== month) {
      month = p.date.slice(0, 7);
      const first = `${month}-01`;
      rows.push({ kind: 'month', key: `m-${month}`, label: monthLabel(p.date, today), first, tint: tintAt(first) });
    }
    rows.push({ kind: 'day', key: `d-${p.date}`, date: p.date, label: dayShort(p.date), when: untilLabel(p.date, today), entries: [p.entry], tint: tintAt(p.date) });
  }

  const staged = new Set(input.milestones.filter(isStage).map((m) => m.goalId));
  const undated = goals
    .filter((g) => !g.targetDate && !staged.has(g.id))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(0, UNDATED_MAX)
    .map((g) => ({ goalId: g.id, title: g.title, pillar: g.pillar }));

  const firstDay = rows.find((r): r is Extract<AheadRow, { kind: 'day' }> => r.kind === 'day');
  const next = firstDay ? { main: firstDay.entries[0]!.main, when: firstDay.when } : undefined;

  return { today: todayRow, running, rows, undated, next, empty: !running.length && !rows.length && !undated.length };
}
