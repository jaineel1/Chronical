/**
 * The lines to start a talk with, built from what is true now, with no model call. Pure: the hook in
 * `useStarters.ts` gathers the facts.
 */

export const MAX_STARTERS = 5;

export interface StarterFacts {
  /** Jots kept with no answer yet. */
  jots: number;
  /** The deck with the most cards due, when any are due. */
  dueDeck?: string;
  /** Late dated items plus late promises. */
  late: number;
  /** A program with a stage running today (the goal's title). */
  program?: string;
  /** The clock hour, 0 to 23. */
  hour: number;
  /** The day's rollover hour: the small hours still belong to the evening. */
  rollover: number;
}

function short(text: string, max = 32): string {
  const t = text.trim().replace(/\s+/g, ' ');
  return t.length > max ? `${t.slice(0, max - 3).trimEnd()}...` : t;
}

/** At most five, the most pressing first; "What do I do now" always closes the list. */
export function starters(f: StarterFacts): string[] {
  const out: string[] = [];
  if (f.jots > 0) out.push('File what I jotted');
  if (f.late > 0) out.push('What am I late on');
  if (f.dueDeck) out.push(`Quiz me on ${short(f.dueDeck)}`);
  if (f.program) out.push(`How is ${short(f.program)} going`);
  const morning = f.hour >= f.rollover && f.hour < 12;
  const evening = f.hour >= 18 || f.hour < f.rollover;
  if (morning) out.push('Plan my day');
  else if (evening) out.push('Close my day');
  return [...out.slice(0, MAX_STARTERS - 1), 'What do I do now'];
}

/** The running stage of a program: `from` <= today <= `dueDate`, not done. */
export function isRunningStage(m: { from?: string; dueDate?: string; doneAt?: string }, today: string): boolean {
  return !!m.from && !!m.dueDate && !m.doneAt && m.from <= today && today <= m.dueDate;
}
