import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/data/db';
import { routineLogRepo } from '@/data/repo';
import { seedDemo } from '@/data/seed';
import { freshStart, freshStartSummary } from './fresh';

describe('freshStart', () => {
  beforeEach(async () => {
    await seedDemo();
  });

  it('archives every routine and parks every active goal, deleting nothing', async () => {
    const routinesBefore = await db.routines.count();
    const goalsBefore = await db.goals.count();
    const logsBefore = await db.routineLogs.count();
    const milestones = await db.milestones.count();
    const r = await freshStart();
    expect(r).toEqual({ routines: 8, goals: 8 });
    expect(await db.routines.count()).toBe(routinesBefore);
    expect(await db.goals.count()).toBe(goalsBefore);
    expect(await db.routineLogs.count()).toBe(logsBefore);
    expect(await db.milestones.count()).toBe(milestones);
    expect((await db.routines.toArray()).every((x) => x.archived && !!x.archivedAt)).toBe(true);
    expect((await db.goals.toArray()).every((g) => g.status === 'paused')).toBe(true);
    expect((await db.profile.get('me'))?.freshStartAt).toBeTruthy();
    // A second one has nothing left to do.
    expect(await freshStart()).toEqual({ routines: 0, goals: 0 });
    // History still reads: the logs of yesterday are there.
    const someRoutine = (await db.routines.toArray())[0]!;
    expect((await routineLogRepo.recent(someRoutine.id)).length).toBeGreaterThan(0);
  });

  it('says it in one line', () => {
    expect(freshStartSummary(8, 1)).toBe('Archive 8 routines and park 1 goal. History stays.');
  });
});
