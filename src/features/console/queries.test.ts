import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/data/db';
import { profileRepo, resetAll, routineLogRepo, routineRepo } from '@/data/repo';
import { seedDemo } from '@/data/seed';
import { todayKey } from '@/lib/dates';
import { readPotential, readRecentDays } from './queries';

describe('the demo: Potential and Trends agree', () => {
  beforeEach(async () => {
    await seedDemo();
  });

  it('reads the routines done in the last 14 days from the routine logs, not as 0%', async () => {
    const today = todayKey();
    const pot = await readPotential(today);
    const shares = pot.rows.map((r) => r.share).filter((s): s is number => s !== undefined);
    expect(shares.length).toBe(5);
    const overall = shares.reduce((a, b) => a + b, 0) / shares.length;
    expect(overall).toBeGreaterThan(0.5);
    const days = await readRecentDays(today);
    const past = days.slice(0, -1).map((d) => d.routines).filter((s): s is number => s !== undefined);
    const trend = past.reduce((a, b) => a + b, 0) / past.length;
    // Weighted by pillar against counted by routine: close, not equal.
    expect(Math.abs(overall - trend)).toBeLessThan(0.2);
  });
});

describe('readRecentDays', () => {
  const today = '2026-11-25';
  beforeEach(async () => {
    await resetAll();
    await profileRepo.ensure('Jai');
  });

  async function routine(name: string, createdAt: string, extra: { archived?: boolean; archivedAt?: string } = {}) {
    const r = await routineRepo.create({ name, pillar: 'BODY', subStat: 'Strength', weight: 2, days: [], upside: '', cost: '', streak: 0, shields: 1, archived: extra.archived ?? false, archivedAt: extra.archivedAt, sortOrder: 0 });
    await db.routines.put({ ...r, createdAt });
    return r;
  }

  it('does not count a routine before it was made or after it was archived', async () => {
    const old = await routine('Gym', '2026-11-01T10:00:00.000Z', { archived: true, archivedAt: '2026-11-22T10:00:00.000Z' });
    const fresh = await routine('Run', '2026-11-23T10:00:00.000Z');
    for (const d of ['2026-11-20', '2026-11-21']) await routineLogRepo.set(old.id, d, true);
    await routineLogRepo.set(fresh.id, '2026-11-24', true);
    const days = await readRecentDays(today, 6);
    const by = Object.fromEntries(days.map((d) => [d.date, d.routines]));
    expect(by['2026-11-20']).toBe(1); // only Gym existed and it was done
    expect(by['2026-11-22']).toBeUndefined(); // Gym archived that day, Run not made yet
    expect(by['2026-11-24']).toBe(1); // only Run, done
    expect(by[today]).toBe(0);
  });

  it('keeps an archived routine without a date live through its last log', async () => {
    const old = await routine('Gym', '2026-11-01T10:00:00.000Z', { archived: true });
    await routineLogRepo.set(old.id, '2026-11-21', false);
    const days = await readRecentDays(today, 6);
    const by = Object.fromEntries(days.map((d) => [d.date, d.routines]));
    expect(by['2026-11-21']).toBe(0);
    expect(by['2026-11-22']).toBeUndefined();
  });
});

describe('readConsoleExtras', () => {
  it('gathers promises, the plan, talks of earlier days, and after a fresh start, history labelled', async () => {
    const { seedDemo: seed } = await import('@/data/seed');
    const { dayLogRepo, noteRepo } = await import('@/data/repo');
    const { addDays } = await import('@/lib/dates');
    const { freshStart } = await import('./fresh');
    const { readConsoleExtras } = await import('./queries');
    const { gatherNightlyInput } = await import('@/features/campfire/gather');
    const { buildConsoleContext } = await import('@/lib/prompt/console');
    await seed();
    const today = todayKey();
    await dayLogRepo.update(today, { quests: [{ id: 'p1', text: 'Call Mentor', done: false, by: 'talk' }], plan: [{ id: 'b', start: '06:00', end: '06:30', text: 'Plan the week' }, { id: 'c', start: '00:30', end: '01:00', text: 'Wind down' }] });
    await dayLogRepo.update(addDays(today, -3), { quests: [{ id: 'p2', text: 'Send the proposal', done: false, by: 'talk' }] });
    await noteRepo.add(addDays(today, -1), 'rant', 'Talk with the game master\n\nYou: too tired for the run\n\nGame master: Noted.');

    const afternoon = new Date();
    afternoon.setHours(13, 0, 0, 0);
    let x = await readConsoleExtras(today, afternoon, [], true, { spoken: true });
    expect(x.spoken).toBe(true);
    expect(x.firstTalkToday).toBe(true);
    expect(x.setup).toBe(false);
    expect(x.promises?.today).toEqual([{ text: 'Call Mentor', done: false }]);
    expect(x.promises?.overdue).toEqual([{ text: 'Send the proposal', date: addDays(today, -3), daysLate: 3 }]);
    expect(x.planToday?.[0]).toMatchObject({ text: 'Plan the week', when: 'over' });
    // After midnight is the tail of the game day, still ahead in the afternoon.
    expect(x.planToday?.[1]).toMatchObject({ text: 'Wind down', when: 'ahead' });
    expect(x.talks?.[0]).toMatchObject({ date: addDays(today, -1), total: 2 });
    expect(x.allRoutines).toHaveLength(8);
    expect(x.goals).toHaveLength(8);
    expect(x.quests.map((q) => q.text)).not.toContain('Call Mentor');
    // Every life area, counted from the demo's goals and routines, with "not now" from the mind web.
    expect(x.areas?.map((a) => a.id)).toHaveLength(11);
    expect(x.areas?.reduce((n, a) => n + a.goals, 0)).toBe(8);
    expect(x.areas?.reduce((n, a) => n + a.routines, 0)).toBe(8);
    await db.webNodes.add({ id: 'la', createdAt: 'x', updatedAt: 'x', type: 'topic', label: 'Life areas', summaryMd: '', facts: [{ date: today, text: 'Not now: Home.' }], firstSeen: today, lastSeen: today, mentions: 1, importance: 2 });
    expect((await readConsoleExtras(today, afternoon, [], true)).areas?.find((a) => a.id === 'home')?.notNowUntil).toBe(addDays(today, 14));

    await freshStart();
    x = await readConsoleExtras(today, new Date(), [], true);
    expect(x.setup).toBe(true);
    expect(x.allRoutines).toEqual([]);
    expect(x.retired?.routines).toHaveLength(8);
    expect(x.stateOfMeBeforeFreshStart).toBeTruthy();
    const md = buildConsoleContext(await gatherNightlyInput(today), x);
    expect(md).toContain('## Setup');
    expect(md).toContain('Archived routines: Gym · Run, 8 km at 5:52 · Evening skincare');
    expect(md).toContain('Written before they started fresh');
    expect(md).toContain('## Routines\nNone in the game yet.');
    expect(md).toContain('## Goals\nNo active goals.');
    expect(x.areas?.every((a) => !a.goals && !a.routines)).toBe(true);
    expect(md).toContain('0 of 11 have something set.');
  });
});

describe('holding', () => {
  it('counts due days done over the last 14 days, or since the routine was added', async () => {
    const { holding } = await import('./queries');
    const log = (date: string, done = true) => ({ date, done });
    // Mondays and Wednesdays, added long ago: two weeks hold 4 due days.
    const old = holding({ days: [1, 3], createdAt: '2026-01-01T12:00:00.000Z' }, [log('2026-11-16'), log('2026-11-18'), log('2026-11-23', false)], '2026-11-26', 4);
    expect(old).toEqual({ done: 2, due: 4 });
    // Added three days ago, every day: 3 due days before today.
    const fresh = holding({ days: [], createdAt: '2026-11-23T12:00:00.000Z' }, [log('2026-11-23'), log('2026-11-25'), log('2026-11-26')], '2026-11-26', 4);
    expect(fresh).toEqual({ done: 2, due: 3, since: '2026-11-23' });
  });
});
