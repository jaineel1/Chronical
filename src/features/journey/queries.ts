/** Live reads for the Journey screen and its home tile. Read-only: nothing here writes. */
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/data/db';
import { usePillars, useProfile } from '@/data/hooks';
import { computeBadges } from '@/lib/game/achievements';
import { dayNoFor } from '@/lib/game/calendar';
import { promisesIn } from '@/lib/game/quests';
import { playerSummary } from '@/lib/game/xp';
import { DEFAULT_ROLLOVER_HOUR } from '@/lib/dates';
import { loadSummaries } from '@/features/trackers/lib/load';
import { buildAhead, type AheadView } from './lib/ahead';
import { buildSoFar, type SoFarView } from './lib/soFar';

/** The path ahead from `today`. */
export function useAhead(today: string): AheadView | undefined {
  return useLiveQuery(async () => {
    const [goals, milestones, dated, log, summaries] = await Promise.all([
      db.goals.toArray(),
      db.milestones.toArray(),
      db.dated.toArray(),
      db.dayLogs.where('date').equals(today).first(),
      loadSummaries(today, { recentOnly: true }),
    ]);
    return buildAhead({
      today,
      goals,
      milestones,
      dated,
      promises: promisesIn(log?.quests ?? []).map((q) => ({ text: q.text, done: q.done })),
      trackers: summaries.map((s) => ({ tracker: s.tracker, pace: s.pace })),
    });
  }, [today]);
}

/** The path behind, newest first, `weeks` calendar weeks of it. */
export function useSoFar(today: string, weeks: number): SoFarView | undefined {
  return useLiveQuery(async () => {
    const [profile, dayLogs, routines, routineLogs, meals, photos, pillars, achievements, skills, summaries, dated, goals, milestones, pages] = await Promise.all([
      db.profile.get('me'),
      db.dayLogs.toArray(),
      db.routines.toArray(),
      db.routineLogs.toArray(),
      db.meals.toArray(),
      db.photos.toArray(),
      db.pillarState.toArray(),
      db.achievements.toArray(),
      db.skills.toArray(),
      loadSummaries(today),
      db.dated.toArray(),
      db.goals.toArray(),
      db.milestones.toArray(),
      db.pages.toArray(),
    ]);
    if (!profile) return undefined;
    const badges = computeBadges({ routines, routineLogs, dayLogs, meals, photos, pillarPoints: pillars.map((p) => p.points) });
    const skillName = new Map(skills.map((s) => [s.id, s.name]));
    return buildSoFar({
      today,
      rollover: profile.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR,
      startedAt: profile.startedAt,
      freshStartAt: profile.freshStartAt,
      dayLogs,
      routines,
      routineLogs,
      badges,
      achievements: achievements.map((a) => ({ id: a.id, date: a.date, text: a.text, skill: skillName.get(a.skillId) })),
      trackers: summaries.map((s) => ({ tracker: s.tracker, days: s.days })),
      dated,
      goals,
      milestones,
      pages,
      weeks,
    });
  }, [today, weeks]);
}

/** The day number and the player's level, as the home shows them. */
export function useDayAndLevel(today: string): { dayNo?: number; level?: number } {
  const profile = useProfile();
  const pillars = usePillars();
  const rollover = profile?.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  return {
    dayNo: profile ? dayNoFor(profile.startedAt, today, rollover) : undefined,
    level: pillars ? Math.floor(playerSummary(pillars).level) : undefined,
  };
}
