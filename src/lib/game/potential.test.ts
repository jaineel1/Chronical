import { describe, expect, it } from 'vitest';
import { levelFromPoints } from './level';
import { ceilingPerDay, countsOn, pacePerDay, pillarPointsMoved, potential, routineShare } from './potential';

const routine = (pillar: 'BODY' | 'MIND', weight: number, days: number[] = [], archived = false) => ({ pillar, weight, days, archived });
const night = (date: string, stats: { target: string; delta: number }[], applied = true) => ({
  date,
  routineStats: stats,
  stats: [],
  statsAppliedAt: applied ? `${date}T22:00:00.000Z` : undefined,
});

describe('pillarPointsMoved', () => {
  it('counts a pillar line in full and a sub-stat line as a quarter', () => {
    const moved = pillarPointsMoved([
      { target: 'Body', delta: 2 },
      { target: 'Body/Endurance', delta: 2 },
      { target: 'Running', from: 60, to: 62 },
    ]);
    expect(moved.BODY).toBe(2.5);
    expect(moved.MIND).toBe(0);
  });
});

describe('ceilingPerDay', () => {
  it('spreads each routine over the days it is scheduled and skips archived ones', () => {
    const c = ceilingPerDay([routine('BODY', 4), routine('BODY', 2, [1, 3, 5]), routine('MIND', 5, [], true)]);
    // 4 a day every day, plus 2 on three days of seven, each a quarter of a pillar point.
    expect(c.BODY).toBeCloseTo((4 + (2 * 3) / 7) / 4);
    expect(c.MIND).toBe(0);
  });
});

describe('pacePerDay', () => {
  it('averages applied nights over the window and ignores today and unapplied nights', () => {
    const logs = [
      night('2026-11-20', [{ target: 'Body/Strength', delta: 4 }]),
      night('2026-11-21', [{ target: 'Body/Strength', delta: 4 }], false),
      night('2026-11-25', [{ target: 'Body/Strength', delta: 4 }]),
    ];
    expect(pacePerDay(logs, '2026-11-25').BODY).toBeCloseTo(1 / 14);
  });

  it('averages a young game over its own age', () => {
    const logs = [night('2026-11-24', [{ target: 'Body', delta: 3 }])];
    expect(pacePerDay(logs, '2026-11-25', '2026-11-23').BODY).toBeCloseTo(1.5);
  });
});

describe('potential', () => {
  it('projects each pillar along both lines', () => {
    const rows = potential({
      pillars: { BODY: { points: 50 } },
      routines: [routine('BODY', 4)],
      logs: [night('2026-11-24', [{ target: 'Body/Strength', delta: 4 }])],
      today: '2026-11-25',
      startedOn: '2026-11-11',
    });
    const body = rows.find((r) => r.pillar === 'BODY')!;
    expect(body.level).toBeCloseTo(10);
    expect(body.ceilingPerDay).toBe(1);
    expect(body.pacePerDay).toBeCloseTo(1 / 14);
    expect(body.share).toBeCloseTo(1 / 14);
    expect(body.atCeiling).toBeCloseTo(levelFromPoints(140));
    expect(body.atPace).toBeCloseTo(levelFromPoints(50 + 90 / 14));
    expect(rows.find((r) => r.pillar === 'MIND')!.share).toBeUndefined();
  });

  it('never projects below zero points', () => {
    const rows = potential({ pillars: { BODY: { points: 1 } }, routines: [], logs: [night('2026-11-24', [{ target: 'Body', delta: -5 }])], today: '2026-11-25' });
    expect(rows[0]!.atPace).toBe(0);
  });
});

describe('routineShare', () => {
  const r = (id: string, pillar: 'BODY' | 'MIND', weight: number, extra: Partial<{ archived: boolean; archivedAt: string; createdAt: string }> = {}) => ({
    id,
    pillar,
    weight,
    days: [] as number[],
    archived: extra.archived ?? false,
    archivedAt: extra.archivedAt,
    createdAt: extra.createdAt ?? '2026-11-01T10:00:00.000Z',
  });

  it('is the weight done over the weight due, per pillar, leaving today out', () => {
    const logs = [
      { routineId: 'a', date: '2026-11-24', done: true },
      { routineId: 'b', date: '2026-11-24', done: false },
      { routineId: 'a', date: '2026-11-25', done: true },
    ];
    const s = routineShare([r('a', 'BODY', 3), r('b', 'BODY', 1)], logs, '2026-11-25', { windowDays: 1 });
    expect(s.BODY).toBeCloseTo(0.75);
    expect(s.MIND).toBeUndefined();
  });

  it('feeds potential() so share no longer depends on applied nights', () => {
    const rows = potential({
      pillars: {},
      routines: [r('a', 'BODY', 2)],
      logs: [],
      today: '2026-11-25',
      routineLogs: [{ routineId: 'a', date: '2026-11-24', done: true }],
    });
    expect(rows[0]!.pacePerDay).toBe(0);
    expect(rows[0]!.share).toBeCloseTo(1 / 14);
  });
});

describe('countsOn', () => {
  it('stops counting on the day it was archived, or after its last log when that is not known', () => {
    const base = { createdAt: '2026-11-01T10:00:00.000Z', archived: true };
    expect(countsOn({ ...base, archivedAt: '2026-11-10T10:00:00.000Z' }, '2026-11-09')).toBe(true);
    expect(countsOn({ ...base, archivedAt: '2026-11-10T10:00:00.000Z' }, '2026-11-10')).toBe(false);
    expect(countsOn(base, '2026-11-05', 4, undefined, '2026-11-05')).toBe(true);
    expect(countsOn(base, '2026-11-06', 4, undefined, '2026-11-05')).toBe(false);
    expect(countsOn({ ...base, archived: false }, '2026-10-30')).toBe(false);
  });
});
