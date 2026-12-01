/**
 * The weekly review for Claude: one look kind, `week`, that returns the same text the Week screen shows,
 * and the screen `week` for show. No fields, no writes, no context block.
 */
import { db } from '@/data/db';
import type { AssistantPart } from '@/features/console/partTypes';
import { dayKeyOf, given, type Raw } from '@/features/console/raw';
import { DEFAULT_ROLLOVER_HOUR, todayKey } from '@/lib/dates';
import { lastFullWeek, mondayOf, weekText } from './build';
import { readWeek } from './read';

/** `look week`: the last full week, or the week holding `date`. */
export async function lookWeek(input: Raw, _at?: { date: string }): Promise<string> {
  const profile = await db.profile.get('me');
  if (!profile) throw new Error('There is no game yet, so there is no week to review.');
  const today = todayKey(profile.settings?.rolloverHour ?? DEFAULT_ROLLOVER_HOUR);
  let start = lastFullWeek(today);
  if (given(input.date)) {
    const d = dayKeyOf(input.date, today);
    if (!d) throw new Error(`date is 'today', 'yesterday' or YYYY-MM-DD; ${String(input.date).slice(0, 20)} is not a day.`);
    if (d > today) throw new Error('That week has not started yet.');
    start = mondayOf(d);
  }
  const w = await readWeek(start);
  if (!w) throw new Error('There is no game yet, so there is no week to review.');
  return weekText(w);
}

export const weekPart: AssistantPart = {
  id: 'week',
  shelf: { label: 'Week', path: '/week' },
  looks: { week: lookWeek },
  screens: { week: { path: '/week', label: 'Week' } },
  describe: { look: 'week: the weekly review, Monday to Sunday (date picks the week; default the last full one).' },
  toolNotes:
    'look with what week returns the weekly review as the Week screen shows it: daily checks hit, routines, promises, weight against the week before, sleep, screen time, Instagram, protein, study, money, and the one check hit least. With date, the week holding that day (today gives this week so far). Answer how was my week from it alone.',
  examples: { looks: [{ what: 'week' }, { what: 'week', date: 'today' }] },
};
