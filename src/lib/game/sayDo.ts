/**
 * Say and do: of the promises he made out loud (quests with `by: 'talk'`, kept on the day they are
 * due), how many were kept in the last 7 days, and the same for the 7 days before. A promise due today
 * counts once it is kept; until then it is not due yet, so the number never drops during the day. Pure.
 */
import type { DayLog } from '@/data/types';
import { addDays } from '@/lib/dates';

export interface SayDoWeek {
  kept: number;
  made: number;
}

export interface SayDo {
  week: SayDoWeek;
  before: SayDoWeek;
}

export function sayDo(logs: readonly Pick<DayLog, 'date' | 'quests'>[], today: string): SayDo {
  const weekFrom = addDays(today, -6);
  const beforeFrom = addDays(today, -13);
  const week: SayDoWeek = { kept: 0, made: 0 };
  const before: SayDoWeek = { kept: 0, made: 0 };
  for (const log of logs) {
    if (log.date < beforeFrom || log.date > today) continue;
    const into = log.date >= weekFrom ? week : before;
    for (const q of log.quests ?? []) {
      if (q.by !== 'talk') continue;
      if (log.date === today && !q.done) continue;
      into.made++;
      if (q.done) into.kept++;
    }
  }
  return { week, before };
}

/** "Kept 6 of 9 this week"; undefined when nothing was promised this week. */
export function sayDoText(s: SayDo): string | undefined {
  return s.week.made ? `Kept ${s.week.kept} of ${s.week.made} this week` : undefined;
}

/** The line for Claude: both weeks, in numbers. */
export function sayDoLine(s: SayDo): string | undefined {
  if (!s.week.made && !s.before.made) return undefined;
  const say = (w: SayDoWeek) => (w.made ? `${w.kept} of ${w.made}` : 'none made');
  return `Promises kept: ${say(s.week)} in the last 7 days; ${say(s.before)} in the 7 days before.`;
}
