import { useLiveQuery } from 'dexie-react-hooks';
import { datedRepo } from '@/data/datedRepo';
import { dayLogRepo } from '@/data/repo';
import { useCards } from '@/features/cards/queries';
import { deckStats } from '@/features/cards/stats';
import { useGoalsWithMilestones } from '@/features/editors/queries';
import { daysBetween } from '@/lib/dates';
import { isRunningStage, starters } from './starters';

/** How far back an undone promise still counts as late (as on the Coming up screen). */
const LATE_DAYS = 14;

/** Late dated items and late promises (said to Claude, not kept, on an earlier day). */
function useLate(date: string): number | undefined {
  return useLiveQuery(async () => {
    const [{ overdue }, logs] = await Promise.all([datedRepo.owed(date), dayLogRepo.recent(LATE_DAYS + 1, date)]);
    let promises = 0;
    for (const log of logs) {
      if (daysBetween(log.date, date) <= 0) continue;
      promises += (log.quests ?? []).filter((q) => q.by === 'talk' && !q.done).length;
    }
    return overdue.length + promises;
  }, [date]);
}

/** The starters for the talk, from what is true now. */
export function useStarters({ date, now, rollover, jots }: { date: string; now: Date; rollover: number; jots: number }): string[] {
  const cards = useCards();
  const goals = useGoalsWithMilestones();
  const late = useLate(date) ?? 0;
  const deck = cards ? deckStats(cards, date).find((d) => d.due > 0)?.deck : undefined;
  const program = goals?.find((g) => g.goal.status === 'active' && g.milestones.some((m) => isRunningStage(m, date)))?.goal.title;
  return starters({ jots, late, dueDeck: deck, program, hour: now.getHours(), rollover });
}
