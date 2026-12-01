/** Words and numbers for the Work screens and the part. Pure. */
import { untilLabel } from '@/features/trackers/lib/format';
import type { Project } from '@/data/types';

/** '45 min', '2 h', '3.5 h', '0 h' for nothing. */
export function hoursText(minutes: number): string {
  if (minutes <= 0) return '0 h';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  return `${Math.round((minutes / 60) * 10) / 10} h`;
}

/** '1 h 30 min', '45 min', '2 h': one session, exact. */
export function sessionText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** 'due in 12 days', 'due today', '2 days late', or undefined with no due date. */
export function dueText(p: Pick<Project, 'dueDate'>, today: string): string | undefined {
  if (!p.dueDate) return undefined;
  const u = untilLabel(p.dueDate, today);
  return u.endsWith('late') ? u : `due ${u}`;
}

export const STATUS_WORD: Record<'active' | 'paused' | 'done', string> = { active: 'Active', paused: 'Paused', done: 'Done' };

/** The status he said, read loosely: 'on hold' is paused, 'finished' is done. Undefined when unclear. */
export function statusSaid(v: string | undefined): 'active' | 'paused' | 'done' | undefined {
  const s = (v ?? '').trim().toLowerCase();
  if (['active', 'on', 'running', 'resume', 'resumed', 'started', 'open'].includes(s)) return 'active';
  if (['paused', 'pause', 'on hold', 'hold', 'parked', 'waiting'].includes(s)) return 'paused';
  if (['done', 'finished', 'complete', 'completed', 'shipped', 'delivered', 'closed'].includes(s)) return 'done';
  return undefined;
}
