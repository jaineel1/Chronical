/**
 * A fresh start: every routine still in the game is archived and every active goal is parked
 * ('paused'), so new ones can be set by talking. Nothing is deleted: the logs, streak history,
 * milestones and letters stay, and both can be restored from the editors. Given `before` (ISO), only
 * routines and goals created by then are retired.
 */
import { db } from '@/data/db';
import { profileRepo, routineRepo } from '@/data/repo';
import { goalRepo } from '@/features/editors/lib/repos';
import { nowIso } from '@/lib/dates';

export async function freshStart(opts: { before?: string } = {}): Promise<{ routines: number; goals: number }> {
  // Only what existed by `before` (when the fresh start was proposed): a routine or goal added after
  // that, such as one applied in the same batch, is part of the new start and stays.
  const existed = (row: { createdAt: string }) => !opts.before || row.createdAt <= opts.before;
  return db.transaction('rw', [db.routines, db.goals, db.profile], async () => {
    const at = nowIso();
    const routines = await db.routines.filter((r) => !r.archived && existed(r)).toArray();
    const goals = await db.goals.filter((g) => g.status === 'active' && existed(g)).toArray();
    for (const r of routines) await routineRepo.update(r.id, { archived: true, archivedAt: at });
    for (const g of goals) await goalRepo.update(g.id, { status: 'paused' });
    await profileRepo.update({ freshStartAt: at });
    return { routines: routines.length, goals: goals.length };
  });
}

/** "Archive 8 routines and park 8 goals. History stays." */
export function freshStartSummary(routines: number, goals: number): string {
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  return `Archive ${n(routines, 'routine', 'routines')} and park ${n(goals, 'goal', 'goals')}. History stays.`;
}
