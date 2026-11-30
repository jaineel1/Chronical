/** Goals, the pure part: how far a goal is, what its lines say, and how they read for Claude. No database, no console. */
import { isOpen } from '@/data/goalNoteRepo';
import type { Goal, GoalNote, GoalNoteKind, Milestone } from '@/data/types';
import { currentStage, stagesOf } from '@/features/programs/stages';
import { daysBetween } from '@/lib/dates';

/** How far a goal is: a short label and, when it can be drawn, a fraction from 0 to 1. */
export interface Progress {
  label: string;
  fraction?: number;
}

/** "in 74 days", "tomorrow", "today", "3 days late"; "no date" when the goal has none. */
export function untilText(targetDate: string | undefined, today: string): string {
  if (!targetDate) return 'no date';
  const d = daysBetween(today, targetDate);
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  if (d > 1) return `in ${d} days`;
  return d === -1 ? '1 day late' : `${-d} days late`;
}

/** Stage "2 of 3", else milestones done of total; undefined for a goal with neither. */
export function progressOf(milestones: readonly Milestone[], today: string): Progress | undefined {
  const stages = stagesOf(milestones);
  if (stages.length) {
    const done = stages.filter((s) => s.doneAt).length;
    const cur = currentStage(milestones, today);
    return { label: cur ? `Stage ${cur.n} of ${stages.length}` : `All ${stages.length} stage${stages.length === 1 ? '' : 's'} done`, fraction: done / stages.length };
  }
  if (!milestones.length) return undefined;
  const done = milestones.filter((m) => m.doneAt).length;
  return { label: `${done} of ${milestones.length} milestone${milestones.length === 1 ? '' : 's'} done`, fraction: done / milestones.length };
}

/** A milestone's metric as a fraction, when it has a current and a target. */
export function metricFraction(m: Pick<Milestone, 'current' | 'target'>): number | undefined {
  if (typeof m.current !== 'number' || typeof m.target !== 'number' || m.target <= 0) return undefined;
  return Math.max(0, Math.min(1, m.current / m.target));
}

export const KIND_TITLE: Record<GoalNoteKind, string> = { do: 'Do', dont: 'Do not', advice: 'Claude recommends' };

/** Open lines of a kind, oldest first (the repository gives them in that order). */
export function openOf(notes: readonly GoalNote[], kind: GoalNoteKind): GoalNote[] {
  return notes.filter((n) => n.kind === kind && isOpen(n));
}

/** The newest open recommendation. */
export function newestAdvice(notes: readonly GoalNote[]): GoalNote | undefined {
  return openOf(notes, 'advice').sort((a, b) => b.createdAt.localeCompare(a.createdAt)).at(0);
}

/** Closed recommendations, the most recently closed first. */
export function closedAdvice(notes: readonly GoalNote[], max = Infinity): GoalNote[] {
  return notes
    .filter((n) => n.kind === 'advice' && !isOpen(n))
    .sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? ''))
    .slice(0, max);
}

/** Whose line it is, as a screen says it. */
export function whoText(n: Pick<GoalNote, 'from'>): string {
  return n.from === 'claude' ? 'Claude' : n.from === 'you' ? 'You' : '';
}

/** Whose line it is, as Claude reads it. */
function whoForClaude(n: Pick<GoalNote, 'from'>): string {
  return n.from === 'claude' ? ' (Claude)' : n.from === 'you' ? ' (his)' : '';
}

export function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** The lines of one goal for Claude: what is open, and the last few closed recommendations. */
export function goalNotesText(goal: Pick<Goal, 'title'>, notes: readonly GoalNote[], closedMax = 5): string {
  const out = [`Lines for "${goal.title}":`];
  for (const kind of ['do', 'dont', 'advice'] as const) {
    const open = openOf(notes, kind);
    const head = kind === 'do' ? 'Do' : kind === 'dont' ? 'Do not' : 'Recommended, open';
    if (!open.length) {
      out.push(`${head}: none`);
      continue;
    }
    out.push(`${head}:`);
    for (const n of open) out.push(`- ${n.text}${whoForClaude(n)}`);
  }
  const closed = closedAdvice(notes, closedMax);
  if (closed.length) {
    out.push('Earlier recommendations:');
    for (const n of closed) out.push(`- ${n.text} (${n.outcome === 'done' ? 'he did it' : 'not for him, do not suggest again'})`);
  }
  return out.join('\n');
}

/** One line per goal for `look goalnotes` with no name: counts, and the newest open recommendation. */
export function goalNotesSummary(goal: Pick<Goal, 'title'>, notes: readonly GoalNote[]): string {
  const advice = newestAdvice(notes);
  const open = openOf(notes, 'advice').length;
  const bits = [`${openOf(notes, 'do').length} do`, `${openOf(notes, 'dont').length} do not`, `${open} open advice`];
  return `- ${goal.title}: ${bits.join(', ')}${advice ? `; newest: "${clip(advice.text, 80)}"` : ''}`;
}
