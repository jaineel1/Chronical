/** Words and groups for the to-do list: the screen, the context block and the look share them. Pure. */
import { byUrgency, priorityOf } from '@/data/todoRepo';
import type { Todo } from '@/data/types';
import { daysBetween } from '@/lib/dates';
import { dayShort, whenWords } from '@/features/upcoming/when';

export const PRIORITY_WORD: Record<number, string> = { 1: 'must', 2: 'normal', 3: 'whenever' };

export function isLate(t: Todo, today: string): boolean {
  return !!t.due && t.due < today;
}

/** Due today or late, and still open. */
export function isPressing(t: Todo, today: string): boolean {
  return !t.doneAt && !!t.due && t.due <= today;
}

/** 'by Fri 4 Dec', 'today', '2 days late'. Undefined with no due day. */
export function dueWords(t: Todo, today: string): string | undefined {
  if (!t.due) return undefined;
  const n = daysBetween(today, t.due);
  if (n < 0) return whenWords(t.due, today);
  if (n === 0) return 'due today';
  if (n === 1) return 'due tomorrow';
  return `by ${dayShort(t.due)}`;
}

export interface TodoGroup {
  /** 'late', or the list name, or '' for no list. */
  id: string;
  title: string;
  items: Todo[];
}

/** Open to-dos for the screen: the late ones first (any list), then one group per list, no list last. */
export function groupsOf(open: readonly Todo[], today: string): TodoGroup[] {
  const sorted = open.filter((t) => !t.doneAt).sort(byUrgency);
  const late = sorted.filter((t) => isLate(t, today));
  const rest = sorted.filter((t) => !isLate(t, today));
  const groups: TodoGroup[] = [];
  if (late.length) groups.push({ id: 'late', title: 'Late', items: late });
  const names = [...new Set(rest.map((t) => t.list ?? ''))].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)));
  for (const name of names) {
    groups.push({ id: name || 'none', title: name ? name[0]!.toUpperCase() + name.slice(1) : 'No list', items: rest.filter((t) => (t.list ?? '') === name) });
  }
  return groups;
}

/** One line for a prompt: '- Call the bank (errands, 2 days late, must)'. */
export function promptLine(t: Todo, today: string, text = t.text): string {
  const bits = [t.list, dueWords(t, today), priorityOf(t) !== 2 ? PRIORITY_WORD[priorityOf(t)] : undefined].filter(Boolean);
  return `- ${text}${bits.length ? ` (${bits.join(', ')})` : ''}`;
}
