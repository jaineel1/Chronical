/** Life areas through the tools: `area` on the propose kinds, and `look` by area. */
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/data/db';
import { profileRepo, resetAll, routineRepo } from '@/data/repo';
import { goalRepo } from '@/features/editors/lib/repos';
import { applyChange, parseChange, summarizeChange, type Change, type ChangeContext } from './commands';
import { runLook } from './look';

const DATE = '2026-11-25';

async function ctx(): Promise<ChangeContext> {
  return { routines: await routineRepo.listActive(), skills: [], goals: await db.goals.toArray(), newGoals: [] };
}

function ok(c: Change | string): Change {
  if (typeof c === 'string') throw new Error(c);
  return c;
}

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('propose with area', () => {
  it('add_goal keeps the area, names it when it is not the derived one, and applies it', async () => {
    const c = ok(parseChange({ kind: 'add_goal', title: 'Save 3 months of rent', pillar: 'Work', area: 'Money' }, await ctx()));
    expect(c).toMatchObject({ kind: 'add_goal', area: 'money' });
    expect(summarizeChange(c)).toBe('Add the goal "Save 3 months of rent" (Work, area Money)');
    const same = ok(parseChange({ kind: 'add_goal', title: 'Squat 100 kg', pillar: 'Body', area: 'body' }, await ctx()));
    expect(summarizeChange(same)).toBe('Add the goal "Squat 100 kg" (Body)');
    await applyChange(c, DATE);
    expect((await db.goals.toArray())[0]?.area).toBe('money');
  });

  it('add_routine keeps the area and applies it', async () => {
    const c = ok(parseChange({ kind: 'add_routine', name: 'Sunday admin', pillar: 'Work', subStat: 'Output', area: 'home', days: [0] }, await ctx()));
    expect(summarizeChange(c)).toContain(', area Home)');
    await applyChange(c, DATE);
    expect((await routineRepo.listActive())[0]?.area).toBe('home');
    // The derived one is not repeated.
    const call = ok(parseChange({ kind: 'add_routine', name: 'Call home', pillar: 'Mind', subStat: 'Connection', area: 'people' }, await ctx()));
    expect(summarizeChange(call)).not.toContain('area');
  });

  it('update_goal and update_routine change the area, and "none" goes back to the derived one', async () => {
    const g = await goalRepo.save({ title: 'Ten clients', pillar: 'WORK', why: '', status: 'active' }, [], []);
    await routineRepo.create({ name: 'Budget', pillar: 'WORK', subStat: 'Focus', weight: 2, days: [], upside: '', cost: '', streak: 0, shields: 1, archived: false, sortOrder: 0, area: 'money' });
    const ug = ok(parseChange({ kind: 'update_goal', id: g.id, area: 'direction' }, await ctx()));
    expect(summarizeChange(ug)).toBe('Change the goal "Ten clients": area Direction');
    await applyChange(ug, DATE);
    expect((await db.goals.get(g.id))?.area).toBe('direction');
    const ur = ok(parseChange({ kind: 'update_routine', name: 'Budget', area: 'none' }, await ctx()));
    expect(summarizeChange(ur)).toBe('Change the routine "Budget": area from its pillar');
    await applyChange(ur, DATE);
    expect((await routineRepo.listActive())[0]?.area).toBeUndefined();
    // The same area again is no change.
    expect(parseChange({ kind: 'update_goal', id: g.id, area: 'direction' }, await ctx())).toMatch(/Nothing about Ten clients would change/);
  });

  it('refuses an area that is not one, with the reason', async () => {
    const c = parseChange({ kind: 'add_goal', title: 'Rich', pillar: 'Work', area: 'wealth' }, await ctx());
    expect(c).toBe('"wealth" is not a life area: use one of body, looks, mind, learning, work, money, people, fun, attention, home, direction.');
    expect(parseChange({ kind: 'add_routine', name: 'X', pillar: 'Body', area: 'gym' }, await ctx())).toMatch(/not a life area/);
  });
});

describe('look by area', () => {
  it('lists its goals, routines and the mind-web facts that mention it', async () => {
    await goalRepo.save({ title: 'Emergency fund', pillar: 'WORK', why: '', status: 'active', area: 'money' }, [], []);
    await goalRepo.save({ title: 'Old plan', pillar: 'WORK', why: '', status: 'paused', area: 'money' }, [], []);
    await routineRepo.create({ name: 'Track spending', pillar: 'WORK', subStat: 'Focus', weight: 1, days: [], upside: '', cost: '', streak: 0, shields: 1, archived: false, sortOrder: 0, area: 'money' });
    await db.webNodes.add({ id: 'w1', createdAt: 'x', updatedAt: 'x', type: 'topic', label: 'Life areas', summaryMd: '', facts: [{ date: '2026-11-24', text: 'Not now: Money.' }], firstSeen: DATE, lastSeen: DATE, mentions: 1, importance: 2 });
    const text = await runLook({ date: DATE }, { what: 'area', name: 'Money' });
    expect(text).toContain('# Money (earning, spending, saving, investing)');
    expect(text).toContain('- Emergency fund');
    expect(text).toContain('- Track spending');
    expect(text).toContain('Not active: Old plan (parked)');
    expect(text).toContain('Life areas: Not now: Money.');
    expect(text).toContain('leave it until 2026-12-08');
    expect(await runLook({ date: DATE }, { what: 'area', name: 'home' })).toContain('No active goal.\nNo routine.');
    await expect(runLook({ date: DATE }, { what: 'area', name: 'wealth' })).rejects.toThrow(/No life area called "wealth"/);
  });
});
