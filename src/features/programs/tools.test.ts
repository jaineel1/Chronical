/** The program kinds of `propose`: stages on add_milestone, update_milestone, remove_milestone, page and tracker on goals. */
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/data/db';
import { profileRepo, resetAll } from '@/data/repo';
import type { Goal } from '@/data/types';
import { applyChange, parseChange, readChangeContext, runDecide, runPropose, summarizeChange, type Change } from '@/features/console/commands';
import { makeHost, TEST_DATE } from '@/features/console/testHost';
import { goalRepo } from '@/features/editors/lib/repos';

let cut: Goal;

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
  cut = await goalRepo.save({ title: 'Cut to 68 kg', pillar: 'BODY', why: '', status: 'active' }, [
    { title: 'Set the deficit', from: '2026-11-24', dueDate: '2026-12-21', focus: '1,900 kcal a day' },
    { title: 'Weigh-in log', dueDate: '2026-12-31' },
  ], []);
  await goalRepo.save({ title: 'Ten clients', pillar: 'WORK', why: '', status: 'active' }, [{ title: 'Pitch deck' }, { title: 'Pitch call list' }], []);
});

async function parse(raw: Record<string, unknown>): Promise<Change | string> {
  return parseChange(raw, await readChangeContext([raw], []));
}

async function stagesOfCut() {
  return (await db.milestones.where('goalId').equals(cut.id).toArray()).filter((m) => m.from).sort((a, b) => a.from!.localeCompare(b.from!));
}

describe('add_milestone with from is a stage', () => {
  it('parses, says "stage" with its number and dates, and applies with from and focus', async () => {
    const c = await parse({ kind: 'add_milestone', goal: 'Cut to 68', title: 'Hold the deficit', from: '2026-12-22', dueDate: '2027-01-18', focus: 'Same kcal, 10k steps' });
    if (typeof c === 'string') throw new Error(c);
    expect(summarizeChange(c)).toBe('Add stage 2 to Cut to 68 kg: Hold the deficit, 22 Dec to 18 Jan. Focus: Same kcal, 10k steps');
    await applyChange(c, TEST_DATE);
    const stages = await stagesOfCut();
    expect(stages.map((s) => [s.title, s.from, s.dueDate, s.focus])).toEqual([
      ['Set the deficit', '2026-11-24', '2026-12-21', '1,900 kcal a day'],
      ['Hold the deficit', '2026-12-22', '2027-01-18', 'Same kcal, 10k steps'],
    ]);
  });

  it('refuses a stage without an end, or ending before it starts', async () => {
    expect(await parse({ kind: 'add_milestone', goal: 'Cut', title: 'Hold', from: '2026-12-22' })).toMatch(/needs a dueDate/);
    expect(await parse({ kind: 'add_milestone', goal: 'Cut', title: 'Hold', from: '2026-12-22', dueDate: '2026-12-01' })).toMatch(/ends \(2026-12-01\) before it starts/);
    expect(await parse({ kind: 'add_milestone', goal: 'Cut', title: 'Hold', from: 'next week', dueDate: '2027-01-18' })).toMatch(/first day, YYYY-MM-DD/);
  });

  it('refuses one that overlaps, naming the stage it hits', async () => {
    expect(await parse({ kind: 'add_milestone', goal: 'Cut', title: 'Hold', from: '2026-12-20', dueDate: '2027-01-18' })).toMatch(/overlaps the stage "Set the deficit"/);
  });

  it('a program proposed at once: stages of a new goal are numbered in order and checked against each other', async () => {
    const h = makeHost();
    const r = await runPropose(h.host, {
      changes: [
        { kind: 'add_goal', title: 'Exam prep', pillar: 'Mind', page: 'Exam method', tracker: 'Mock scores' },
        { kind: 'add_milestone', goal: 'Exam prep', title: 'Cover the syllabus', from: '2026-12-01', dueDate: '2026-12-20', focus: 'Two chapters a day' },
        { kind: 'add_milestone', goal: 'Exam prep', title: 'Mocks', from: '2026-12-21', dueDate: '2027-01-10', focus: 'One mock a day' },
        { kind: 'add_milestone', goal: 'Exam prep', title: 'Clash', from: '2027-01-05', dueDate: '2027-01-12' },
      ],
    });
    expect(r.proposed).toEqual([
      '1. Add the goal "Exam prep" (Mind, method in the page "Exam method", measured by Mock scores)',
      '2. Add stage 1 to Exam prep: Cover the syllabus, 1 Dec to 20 Dec. Focus: Two chapters a day',
      '3. Add stage 2 to Exam prep: Mocks, 21 Dec to 10 Jan. Focus: One mock a day',
    ]);
    expect(r.problems.join(' ')).toMatch(/"Clash".*overlaps the stage "Mocks"/);
    h.host.turn = 2;
    const d = await runDecide(h.host, { apply: 'all' });
    expect(d.problems ?? []).toEqual([]);
    const goal = (await db.goals.toArray()).find((g) => g.title === 'Exam prep')!;
    expect([goal.page, goal.tracker]).toEqual(['Exam method', 'Mock scores']);
    expect((await db.milestones.where('goalId').equals(goal.id).toArray()).map((m) => m.from).sort()).toEqual(['2026-12-01', '2026-12-21']);
  });

  it('without from it stays a milestone, as before', async () => {
    const c = await parse({ kind: 'add_milestone', goal: 'Cut', title: 'Buy a scale', dueDate: '2026-12-01' });
    if (typeof c === 'string') throw new Error(c);
    expect(summarizeChange(c)).toBe('Add the milestone "Buy a scale" to "Cut to 68 kg", due Tuesday, 1 December');
  });
});

describe('update_milestone', () => {
  it('closes a stage by voice', async () => {
    const c = await parse({ kind: 'update_milestone', goal: 'Cut to 68 kg', title: 'set the deficit', done: true });
    if (typeof c === 'string') throw new Error(c);
    expect(summarizeChange(c)).toBe('Close stage 1 of Cut to 68 kg (Set the deficit)');
    await applyChange(c, TEST_DATE);
    expect((await stagesOfCut())[0]!.doneAt).toBeTruthy();
    const back = await parse({ kind: 'update_milestone', goal: cut.id, title: 'Set the deficit', done: false });
    if (typeof back === 'string') throw new Error(back);
    await applyChange(back, TEST_DATE);
    expect((await stagesOfCut())[0]!.doneAt).toBeUndefined();
  });

  it('moves, renames and re-focuses; makes a milestone a stage', async () => {
    const c = await parse({ kind: 'update_milestone', goal: 'Cut', title: 'Set the deficit', newTitle: 'Find the deficit', dueDate: '2026-12-28', focus: '2,000 kcal' });
    if (typeof c === 'string') throw new Error(c);
    expect(summarizeChange(c)).toBe('Change stage 1 of Cut to 68 kg (Set the deficit): rename to "Find the deficit", ends 28 Dec, focus: 2,000 kcal');
    await applyChange(c, TEST_DATE);
    const s = (await stagesOfCut())[0]!;
    expect([s.title, s.dueDate, s.focus]).toEqual(['Find the deficit', '2026-12-28', '2,000 kcal']);
    const m = await parse({ kind: 'update_milestone', goal: 'Cut', title: 'Weigh-in log', from: '2026-12-29' });
    if (typeof m === 'string') throw new Error(m);
    expect(summarizeChange(m)).toBe('Change stage 2 of Cut to 68 kg (Weigh-in log): starts 29 Dec');
  });

  it('refuses bad dates and overlaps', async () => {
    expect(await parse({ kind: 'update_milestone', goal: 'Cut', title: 'Set the deficit', dueDate: '2026-11-01' })).toMatch(/before it starts/);
    expect(await parse({ kind: 'update_milestone', goal: 'Cut', title: 'Weigh-in log', from: '2026-12-01' })).toMatch(/overlaps the stage "Set the deficit"/);
    expect(await parse({ kind: 'update_milestone', goal: 'Cut', title: 'Set the deficit', dueDate: 'soon' })).toMatch(/YYYY-MM-DD/);
  });

  it('asks when the title is ambiguous, and says what a goal has when it is missing', async () => {
    expect(await parse({ kind: 'update_milestone', goal: 'Ten clients', title: 'Pitch', done: true })).toMatch(/could be .* ask which/);
    expect(await parse({ kind: 'update_milestone', goal: 'Cut', title: 'Swim', done: true })).toMatch(/no milestone called "Swim"; it has Set the deficit, Weigh-in log/);
    expect(await parse({ kind: 'update_milestone', title: 'Swim', done: true })).toMatch(/which goal/);
    expect(await parse({ kind: 'update_milestone', goal: 'Cut', title: 'Set the deficit' })).toMatch(/Nothing about/);
  });
});

describe('remove_milestone', () => {
  it('says stage and removes it', async () => {
    const c = await parse({ kind: 'remove_milestone', goal: 'Cut', title: 'Set the deficit' });
    if (typeof c === 'string') throw new Error(c);
    expect(summarizeChange(c)).toBe('Remove stage 1 from Cut to 68 kg: Set the deficit');
    await applyChange(c, TEST_DATE);
    expect(await stagesOfCut()).toEqual([]);
    const m = await parse({ kind: 'remove_milestone', goal: 'Cut', title: 'Weigh-in log' });
    if (typeof m === 'string') throw new Error(m);
    expect(summarizeChange(m)).toBe('Remove the milestone "Weigh-in log" from "Cut to 68 kg"');
  });

  it('asks when ambiguous', async () => {
    expect(await parse({ kind: 'remove_milestone', goal: 'Ten clients', title: 'Pitch' })).toMatch(/ask which/);
  });
});

describe('page and tracker on update_goal', () => {
  it('sets and clears', async () => {
    const set = await parse({ kind: 'update_goal', title: 'Cut', page: 'Cut method', tracker: 'Weight' });
    if (typeof set === 'string') throw new Error(set);
    expect(summarizeChange(set)).toBe('Change the goal "Cut to 68 kg": method in the page "Cut method", measured by Weight');
    await applyChange(set, TEST_DATE);
    expect((await db.goals.get(cut.id))!.tracker).toBe('Weight');
    const clear = await parse({ kind: 'update_goal', title: 'Cut', tracker: 'none' });
    if (typeof clear === 'string') throw new Error(clear);
    expect(summarizeChange(clear)).toBe('Change the goal "Cut to 68 kg": no tracker');
    await applyChange(clear, TEST_DATE);
    expect((await db.goals.get(cut.id))!.tracker).toBeUndefined();
  });
});

describe('look goal', () => {
  it('prints stages in order with dates, focus and state, and the page and tracker', async () => {
    const { runLook } = await import('@/features/console/look');
    await goalRepo.save({ ...cut, page: 'Cut method', tracker: 'Weight' }, [
      ...(await db.milestones.where('goalId').equals(cut.id).toArray()),
      { title: 'Hold the deficit', from: '2026-12-22', dueDate: '2027-01-18', focus: '10k steps' },
      { title: 'Warm-up', from: '2026-11-01', dueDate: '2026-11-20', doneAt: '2026-11-20T10:00:00.000Z' },
    ], []);
    const text = await runLook(makeHost().host, { what: 'goal', name: 'Cut' });
    expect(text).toContain('Method: the notebook page "Cut method" (no page by that title yet)');
    expect(text).toContain('Measured by: Weight');
    expect(text).toContain('Program, 3 stages:');
    expect(text).toContain('1. [x] Warm-up, 2026-11-01 to 2026-11-20: done');
    expect(text).toContain('2. [ ] Set the deficit, 2026-11-24 to 2026-12-21: running, day 2 of 28. Focus: 1,900 kcal a day');
    expect(text).toContain('3. [ ] Hold the deficit, 2026-12-22 to 2027-01-18: starts 22 Dec, in 27 days. Focus: 10k steps');
    expect(text).toMatch(/Milestones:\n- \[ \] Weigh-in log/);
  });
});
