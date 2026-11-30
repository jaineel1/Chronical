/** Live reads for the goals screens and the tile. */
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/data/db';
import { useProfile } from '@/data/hooks';
import { pageRepo } from '@/data/pageRepo';
import { trackerRepo } from '@/data/trackerRepo';
import type { Goal, GoalNote, Milestone, Page, Tracker } from '@/data/types';
import { resolveTracker } from '@/features/programs/part';
import { summarize, RECENT_DAYS } from '@/features/trackers/lib/load';
import { DEFAULT_ROLLOVER_HOUR, addDays, todayKey } from '@/lib/dates';

/** The game day, from the profile's rollover (read when the screen renders). */
export function useDay(): string {
  const profile = useProfile();
  return todayKey(profile?.settings?.rolloverHour ?? DEFAULT_ROLLOVER_HOUR);
}

export interface GoalRow {
  goal: Goal;
  milestones: Milestone[];
  notes: GoalNote[];
}

/** Every goal with its milestones and its lines, oldest goal first. Undefined while loading. */
export function useGoalRows(): GoalRow[] | undefined {
  return useLiveQuery(async () => {
    const [goals, milestones, notes] = await Promise.all([db.goals.toArray(), db.milestones.toArray(), db.goalNotes.toArray()]);
    return goals
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.title.localeCompare(b.title))
      .map((goal) => ({
        goal,
        milestones: milestones.filter((m) => m.goalId === goal.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
        notes: notes.filter((n) => n.goalId === goal.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
      }));
  }, []);
}

/** One goal; null when there is none by that id. */
export function useGoalRow(id: string | undefined): GoalRow | null | undefined {
  return useLiveQuery(async () => {
    const goal = id ? await db.goals.get(id) : undefined;
    if (!goal) return null;
    const [milestones, notes] = await Promise.all([db.milestones.where('goalId').equals(goal.id).sortBy('createdAt'), db.goalNotes.where('goalId').equals(goal.id).toArray()]);
    return { goal, milestones, notes: notes.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)) };
  }, [id]);
}

export interface TrackerFact {
  tracker: Tracker;
  /** A tracker of its own can be opened; one read off the day logs has no page. */
  real: boolean;
  last?: { value: number; date: string };
}

/** The tracker a goal names, with its latest reading; null when the goal names none or it does not resolve. */
export function useGoalTracker(goal: Goal | undefined, today: string): TrackerFact | null | undefined {
  return useLiveQuery(async () => {
    const t = await resolveTracker(goal?.tracker);
    if (!t) return null;
    const real = !t.id.startsWith('source:');
    const s = summarize(t, await trackerRepo.readings(t, { from: addDays(today, -RECENT_DAYS), to: today }), today);
    return { tracker: t, real, last: s.last ? { value: s.last.value, date: s.last.date } : undefined };
  }, [goal?.tracker, today]);
}

/** The notebook page a goal names; null when there is none by that title. */
export function useGoalPage(goal: Goal | undefined): Page | null | undefined {
  return useLiveQuery(async () => (goal?.page ? ((await pageRepo.byTitle(goal.page)) ?? null) : null), [goal?.page]);
}
