/**
 * Stages, the pure part: a milestone with `from` is a stage (a stretch of days from `from` to `dueDate`
 * with one focus); a goal with stages is a program, and its stages run in order of `from`. The tools,
 * `look goal`, the part's context, the goal editor and the map all read stages through here.
 */
import type { Milestone } from '@/data/types';
import { daysBetween, formatShortDate } from '@/lib/dates';

/** The longest focus line a stage keeps. */
export const FOCUS_CHARS = 140;

/** What a stage needs to be placed: its start and its end. */
export interface Span {
  from: string;
  dueDate: string;
}

export type StageState = 'done' | 'running' | 'coming' | 'ended';

export function isStage(m: Pick<Milestone, 'from'>): boolean {
  return typeof m.from === 'string' && m.from.length > 0;
}

/** A goal's stages in the order they run (by start, then by end, then by when they were added). */
export function stagesOf<T extends Pick<Milestone, 'from' | 'dueDate' | 'createdAt'>>(milestones: readonly T[]): T[] {
  return milestones
    .filter(isStage)
    .sort((a, b) => a.from!.localeCompare(b.from!) || (a.dueDate ?? '').localeCompare(b.dueDate ?? '') || a.createdAt.localeCompare(b.createdAt));
}

/** Done when closed; else running from its first to its last day, coming before, ended (and not closed) after. */
export function stageState(m: Pick<Milestone, 'from' | 'dueDate' | 'doneAt'>, today: string): StageState {
  if (m.doneAt) return 'done';
  if (m.from && today < m.from) return 'coming';
  if (m.dueDate && today > m.dueDate) return 'ended';
  return 'running';
}

/** Days in a stage, both ends counted (22 Dec to 18 Jan is 28). */
export function stageLength(s: Span): number {
  return daysBetween(s.from, s.dueDate) + 1;
}

/** Which day of the stage today is, 1-based. */
export function stageDay(s: Span, today: string): number {
  return daysBetween(s.from, today) + 1;
}

/** Two stretches share at least one day. */
export function overlaps(a: Span, b: Span): boolean {
  return a.from <= b.dueDate && b.from <= a.dueDate;
}

/** "22 Dec to 18 Jan". */
export function spanText(s: Partial<Span>): string {
  if (s.from && s.dueDate) return `${formatShortDate(s.from)} to ${formatShortDate(s.dueDate)}`;
  if (s.from) return `from ${formatShortDate(s.from)}`;
  return s.dueDate ? `due ${formatShortDate(s.dueDate)}` : '';
}

/** "ends in 3 days", "ends today", "ended 2 days ago". */
export function endText(dueDate: string, today: string): string {
  const d = daysBetween(today, dueDate);
  if (d === 0) return 'ends today';
  if (d === 1) return 'ends tomorrow';
  if (d > 1) return `ends in ${d} days`;
  return d === -1 ? 'ended yesterday' : `ended ${-d} days ago`;
}

/**
 * The stage a program is on: the running one, else the first that ended and is not closed, else the
 * next to come. Undefined when every stage is done (or there are none). `n` is its 1-based place.
 */
export function currentStage<T extends Pick<Milestone, 'from' | 'dueDate' | 'doneAt' | 'createdAt'>>(milestones: readonly T[], today: string): { stage: T; n: number; of: number; state: StageState } | undefined {
  const stages = stagesOf(milestones);
  const states = stages.map((s) => stageState(s, today));
  const i = [states.indexOf('running'), states.indexOf('ended'), states.indexOf('coming')].find((x) => x >= 0);
  if (i === undefined) return undefined;
  return { stage: stages[i]!, n: i + 1, of: stages.length, state: states[i]! };
}

/** The one line he reads for a stage's state: "done", "running, day 9 of 28", "starts Mon 22 Dec", "ended 2 days ago, not closed". */
export function stateText(m: Pick<Milestone, 'from' | 'dueDate' | 'doneAt'>, today: string): string {
  const state = stageState(m, today);
  switch (state) {
    case 'done':
      return 'done';
    case 'coming':
      return `starts ${formatShortDate(m.from!)}, in ${daysBetween(today, m.from!)} days`;
    case 'ended':
      return `${endText(m.dueDate!, today)}, not closed`;
    case 'running':
      return m.from && m.dueDate ? `running, day ${stageDay({ from: m.from, dueDate: m.dueDate }, today)} of ${stageLength({ from: m.from, dueDate: m.dueDate })}` : 'running';
  }
}

/** The quiet line on a program's map row: "Stage 2 of 3", "All 3 stages done"; undefined for a goal with no stages. */
export function programStageLabel(milestones: readonly Pick<Milestone, 'from' | 'dueDate' | 'doneAt' | 'createdAt'>[], today: string): string | undefined {
  const of = milestones.filter(isStage).length;
  if (!of) return undefined;
  const cur = currentStage(milestones, today);
  return cur ? `Stage ${cur.n} of ${of}` : `All ${of} stage${of === 1 ? '' : 's'} done`;
}
