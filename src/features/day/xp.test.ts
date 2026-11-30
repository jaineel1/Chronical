import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/data/db';
import { dayLogRepo, gameRepo, profileRepo, resetAll, routineLogRepo, routineRepo } from '@/data/repo';
import { sendNight } from '@/features/campfire/nightFlow';
import { pointsForLevel } from '@/lib/game/level';
import { playerSummary } from '@/lib/game/xp';
import { levelXp, routineXp, XP_PER_POINT, xpText } from './xp';

const DATE = '2026-10-12';

async function player() {
  return playerSummary(await gameRepo.pillars());
}

describe('xp', () => {
  it('is 100 XP to a point, defined once', () => {
    expect(XP_PER_POINT).toBe(100);
  });

  it('shows the progress to the next level as whole XP: current over span', () => {
    // Every sub-stat at 10 points: the player has 10 points, level 2.6.
    const x = levelXp(10);
    expect(x.level).toBe(2);
    const from = pointsForLevel(2);
    const to = pointsForLevel(3);
    expect(x.span).toBe(Math.round((to - from) * XP_PER_POINT));
    expect(x.current).toBe(Math.floor((10 - from) * XP_PER_POINT));
    expect(x.share).toBeCloseTo(x.current / x.span, 9);
  });

  it('starts at level 0 with nothing earned and never overflows the span', () => {
    expect(levelXp(0)).toMatchObject({ level: 0, current: 0 });
    const top = levelXp(8.2827); // a hair under level 2's start stays inside level 1
    expect(top.current).toBeLessThanOrEqual(top.span);
  });

  it('gives a routine its weight divided by four sub-stats and five pillars', () => {
    expect(routineXp(10)).toBe(50);
    expect(routineXp(3)).toBe(15);
    expect(routineXp(1.5)).toBeCloseTo(7.5, 9);
    expect(routineXp(-2)).toBe(0);
  });

  it('writes XP whole when whole, else with one decimal', () => {
    expect(xpText(50)).toBe('50');
    expect(xpText(7.5)).toBe('7.5');
    expect(xpText(12.04)).toBe('12');
  });
});

describe('the number on a routine row is true', () => {
  beforeEach(async () => {
    await resetAll();
    await profileRepo.ensure('Test');
    for (const s of await db.subStatState.toArray()) await gameRepo.setSubStatPoints(s.pillar, s.name, 10);
  });

  async function closeDay() {
    await sendNight(DATE, { promptMd: 'x', model: 'Haiku', kind: 'nightly' });
  }

  it.each([10, 3, 4.5])('ticking a weight %s routine and closing the day moves the header by routineXp', async (weight) => {
    const r = await routineRepo.create({ name: 'Gym', pillar: 'BODY', subStat: 'Strength', weight, days: [], upside: '', cost: '', streak: 0, shields: 1, archived: false, sortOrder: 0 });
    const before = await player();
    await routineLogRepo.set(r.id, DATE, true);
    await closeDay();
    const after = await player();

    expect((after.points - before.points) * XP_PER_POINT).toBeCloseTo(routineXp(weight), 6);
    // The header's own figure: the XP inside the level moves by the same number.
    expect(levelXp(after.points).current - levelXp(before.points).current).toBeLessThan(routineXp(weight) + 1);
    expect(levelXp(after.points).current - levelXp(before.points).current).toBeGreaterThan(routineXp(weight) - 1);
  });

  it('adds up across pillars and sub-stats', async () => {
    const a = await routineRepo.create({ name: 'Gym', pillar: 'BODY', subStat: 'Strength', weight: 10, days: [], upside: '', cost: '', streak: 0, shields: 1, archived: false, sortOrder: 0 });
    const b = await routineRepo.create({ name: 'Study', pillar: 'MIND', subStat: 'Focus', weight: 6, days: [], upside: '', cost: '', streak: 0, shields: 1, archived: false, sortOrder: 1 });
    const before = await player();
    await routineLogRepo.set(a.id, DATE, true);
    await routineLogRepo.set(b.id, DATE, true);
    await closeDay();
    expect(((await player()).points - before.points) * XP_PER_POINT).toBeCloseTo(routineXp(10) + routineXp(6), 6);
    expect((await dayLogRepo.get(DATE))?.statsAppliedAt).toBeTruthy();
  });
});
