import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/data/db';
import { profileRepo, resetAll, routineRepo, timetableRepo } from '@/data/repo';
import type { Goal, Pillar } from '@/data/types';
import { goalRepo } from '@/features/editors/lib/repos';
import { applyChange, inApplyOrder, parseChange, runDecide, runPropose, summarizeChange, type Change, type ChangeContext } from './commands';
import { makeHost, TEST_DATE } from './testHost';

async function addRoutine(name: string, pillar: Pillar = 'BODY', extra: Partial<{ days: number[]; window: string }> = {}) {
  return routineRepo.create({ name, pillar, subStat: 'Strength', weight: 3, days: extra.days ?? [], window: extra.window, upside: '', cost: '', streak: 0, shields: 1, archived: false, sortOrder: 0 });
}

async function addGoal(title: string, pillar: Pillar = 'WORK', status: Goal['status'] = 'active') {
  return goalRepo.save({ title, pillar, why: '', status }, [], []);
}

async function ctx(): Promise<ChangeContext> {
  return { routines: await routineRepo.listActive(), skills: [], goals: await db.goals.toArray() };
}

function ok(c: Change | string): Change {
  if (typeof c === 'string') throw new Error(c);
  return c;
}

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('update_routine', () => {
  it('changes only what was named, by name or id, and says it in one line', async () => {
    const gym = await addRoutine('Gym', 'BODY', { days: [1, 3, 5], window: '06:00-07:30' });
    const c = ok(parseChange({ kind: 'update_routine', name: 'gym', weight: 4, days: ['sat', 'sun'], window: '18:00-19:00' }, await ctx()));
    expect(summarizeChange(c)).toBe('Change the routine "Gym": weight 4, Sat, Sun, 18:00-19:00');
    await applyChange(c, TEST_DATE);
    expect(await db.routines.get(gym.id)).toMatchObject({ name: 'Gym', weight: 4, days: [0, 6], window: '18:00-19:00', subStat: 'Strength' });

    const byId = ok(parseChange({ kind: 'update_routine', id: gym.id, newName: 'Evening gym', window: 'none', pillar: 'Mind' }, await ctx()));
    await applyChange(byId, TEST_DATE);
    expect(await db.routines.get(gym.id)).toMatchObject({ name: 'Evening gym', pillar: 'MIND', subStat: 'Calm', window: undefined });
  });

  it('refuses a change that changes nothing, a bad weight, a bad window and an unknown routine', async () => {
    await addRoutine('Gym');
    const c = await ctx();
    expect(parseChange({ kind: 'update_routine', name: 'Gym' }, c)).toMatch(/Nothing about Gym would change/);
    expect(parseChange({ kind: 'update_routine', name: 'Gym', weight: 9 }, c)).toMatch(/1 to 5/);
    expect(parseChange({ kind: 'update_routine', name: 'Gym', window: 'after lunch' }, c)).toMatch(/HH:MM-HH:MM/);
    expect(parseChange({ kind: 'update_routine', name: 'Swim', weight: 2 }, c)).toMatch(/no routine called "Swim"/);
  });
});

describe('archive_routine', () => {
  it('archives with the date, so earlier days still count it', async () => {
    const gym = await addRoutine('Gym');
    await applyChange(ok(parseChange({ kind: 'archive_routine', name: 'gym' }, await ctx())), TEST_DATE);
    const row = await db.routines.get(gym.id);
    expect(row?.archived).toBe(true);
    expect(row?.archivedAt).toBeTruthy();
  });
});

describe('goals', () => {
  it('update_goal: retitle, move the date, clear it', async () => {
    const g = await addGoal('Ten clients');
    const c = ok(parseChange({ kind: 'update_goal', title: 'ten clients', newTitle: 'Twelve clients', targetDate: '2027-03-31' }, await ctx()));
    expect(summarizeChange(c)).toBe('Change the goal "Ten clients": retitle to "Twelve clients", by Wednesday, 31 March');
    await applyChange(c, TEST_DATE);
    expect(await db.goals.get(g.id)).toMatchObject({ title: 'Twelve clients', targetDate: '2027-03-31' });
    await applyChange(ok(parseChange({ kind: 'update_goal', id: g.id, targetDate: 'none' }, await ctx())), TEST_DATE);
    expect((await db.goals.get(g.id))?.targetDate).toBeUndefined();
    expect(parseChange({ kind: 'update_goal', id: g.id, targetDate: '2027-02-30' }, await ctx())).toMatch(/YYYY-MM-DD/);
  });

  it('close_goal: done or parked, nothing else', async () => {
    const g = await addGoal('Ship invoicing');
    const c = await ctx();
    expect(parseChange({ kind: 'close_goal', title: 'Ship invoicing', status: 'deleted' }, c)).toMatch(/"done" or "paused"/);
    const park = ok(parseChange({ kind: 'close_goal', title: 'invoicing', status: 'paused' }, c));
    expect(summarizeChange(park)).toBe('Park the goal "Ship invoicing"');
    await applyChange(park, TEST_DATE);
    expect((await db.goals.get(g.id))?.status).toBe('paused');
    // A parked goal is not active any more, so it cannot be closed again by name.
    expect(parseChange({ kind: 'close_goal', title: 'Ship invoicing', status: 'done' }, await ctx())).toMatch(/no active goal/);
  });

  it('add_milestone: under an active goal, or a goal proposed with it once that is in', async () => {
    const g = await addGoal('Ten clients');
    const m = ok(parseChange({ kind: 'add_milestone', goal: 'Ten clients', title: 'Five proposals out', dueDate: '2026-12-15' }, await ctx()));
    expect(summarizeChange(m)).toBe('Add the milestone "Five proposals out" to "Ten clients", due Tuesday, 15 December');
    await applyChange(m, TEST_DATE);
    expect((await db.milestones.where('goalId').equals(g.id).toArray()).map((x) => x.title)).toEqual(['Five proposals out']);
    expect(parseChange({ kind: 'add_milestone', goal: 'Marathon', title: 'Half' }, await ctx())).toMatch(/no active or proposed goal/);
    expect(parseChange({ kind: 'add_milestone', title: 'Half' }, await ctx())).toMatch(/Say which goal/);
  });
});

describe('set_timetable', () => {
  it('ends the old entries yesterday and starts the new ones today, so past days keep theirs', async () => {
    await timetableRepo.add({ day: 1, start: '09:00', end: '10:00', title: 'Old maths', kind: 'class', from: '2026-08-01' });
    await timetableRepo.add({ day: 2, start: '09:00', end: '10:00', title: 'Old physics', kind: 'class' });
    await timetableRepo.add({ day: 1, start: '11:00', end: '12:00', title: 'Starts later', kind: 'class', from: '2026-12-01' });
    const c = ok(
      parseChange(
        {
          kind: 'set_timetable',
          days: [1],
          entries: [
            { day: 'Mon', start: '10:00', end: '11:00', title: 'DBMS', kind: 'lab', room: 'L2' },
            { day: 1, start: '8:00', end: '9:00', title: 'OS' },
          ],
        },
        await ctx(),
      ),
    );
    expect(summarizeChange(c)).toBe('Replace Monday from today on: 2 slots (Mon 2). Past days keep the old one');
    await applyChange(c, TEST_DATE);
    const rows = await timetableRepo.list();
    expect(rows.find((r) => r.title === 'Old maths')?.to).toBe('2026-11-24');
    expect(rows.find((r) => r.title === 'Old physics')?.to).toBeUndefined(); // Tuesday is not replaced
    expect(rows.find((r) => r.title === 'Starts later')).toBeUndefined(); // never applied to a lived day
    expect(rows.filter((r) => r.from === TEST_DATE).map((r) => `${r.start} ${r.title} ${r.kind}`)).toEqual(['08:00 OS class', '10:00 DBMS lab']);
  });

  it('refuses bad slots and slots outside the days being replaced', async () => {
    const c = await ctx();
    expect(parseChange({ kind: 'set_timetable', entries: [{ day: 1, start: '10:00', end: '09:00', title: 'X' }] }, c)).toMatch(/start before its end/);
    expect(parseChange({ kind: 'set_timetable', days: [2], entries: [{ day: 1, start: '09:00', end: '10:00', title: 'X' }] }, c)).toMatch(/not being replaced \(Mon\)/);
    expect(summarizeChange(ok(parseChange({ kind: 'set_timetable', entries: [], days: [1] }, c)))).toBe('Clear Monday from today on');
  });
});

describe('set_state_of_me', () => {
  it('rewrites the notes read back every night, within about 400 words', async () => {
    const md = '# State of Me\nExams from 1 December. Gym paused for three weeks.\n\nSleep is the lever.';
    const c = ok(parseChange({ kind: 'set_state_of_me', md }, await ctx()));
    expect(summarizeChange(c)).toBe('Rewrite the State of Me (17 words): Exams from 1 December.');
    await applyChange(c, TEST_DATE);
    const p = await profileRepo.get();
    expect(p?.stateOfMeMd).toBe(md);
    expect(p?.stateOfMeAt).toBeTruthy();
    expect(parseChange({ kind: 'set_state_of_me', md: 'word '.repeat(600) }, await ctx())).toMatch(/about 400 words; this one has 600/);
    expect(parseChange({ kind: 'set_state_of_me' }, await ctx())).toMatch(/needs its text/);
  });
});

describe('fresh_start as a change', () => {
  it('says what it will retire and does it after a yes', async () => {
    await addRoutine('Gym');
    await addRoutine('Run');
    await addGoal('Ten clients');
    await addGoal('Old', 'MIND', 'done');
    const c = ok(parseChange({ kind: 'fresh_start' }, await ctx()));
    expect(summarizeChange(c)).toBe('Archive 2 routines and park 1 goal. History stays.');
    await applyChange(c, TEST_DATE);
    expect(await routineRepo.listActive()).toEqual([]);
    expect((await db.goals.toArray()).map((g) => g.status).sort()).toEqual(['done', 'paused']);
    expect(parseChange({ kind: 'fresh_start' }, await ctx())).toMatch(/nothing to retire/);
  });

  it('lets a routine come back under its old name in the same proposal', async () => {
    await addRoutine('Gym');
    const { host } = makeHost();
    const { proposed } = await runPropose(host, {
      changes: [
        { kind: 'fresh_start' },
        { kind: 'add_goal', title: 'Pass the exams', pillar: 'Work', targetDate: '2026-12-20' },
        { kind: 'add_routine', name: 'Gym', pillar: 'Body', weight: 2, days: [1, 3, 5], goal: 'Pass the exams' },
        { kind: 'add_milestone', goal: 'Pass the exams', title: 'Mock test 80%' },
      ],
    });
    expect(proposed).toHaveLength(4);
    host.turn = 2;
    const r = await runDecide(host, { yes: true });
    expect(r.failed).toBeUndefined();
    const active = await routineRepo.listActive();
    const goal = (await db.goals.toArray()).find((g) => g.title === 'Pass the exams')!;
    expect(active).toHaveLength(1);
    expect(active[0]).toMatchObject({ name: 'Gym', goalId: goal.id, weight: 2 });
    expect(await db.milestones.where('goalId').equals(goal.id).count()).toBe(1);
  });
});

describe('propose and decide by number', () => {
  it('accepts one change at the top level, numbers what is waiting, and applies only the items named', async () => {
    const { host, pending, kept } = makeHost();
    const one = await runPropose(host, { kind: 'add_goal', title: 'Ten clients', pillar: 'Work' });
    expect(one.proposed).toEqual(['1. Add the goal "Ten clients" (Work)']);
    const more = await runPropose(host, {
      changes: [
        { kind: 'set_targets', targets: { steps: 9000 } },
        { kind: 'add_person', name: 'Ishaan', circle: 'client' },
        { kind: 'nonsense' },
      ],
    });
    expect(more.proposed).toEqual(['2. Set daily targets: 9,000 steps', '3. Add Ishaan to your people (client, in touch every 14 days)']);
    expect(more.problems[0]).toMatch(/no change called nonsense/);

    host.turn = 2;
    const r = await runDecide(host, { yes: true, items: [1, 3, 9] });
    expect(r.applied).toEqual(['Add the goal "Ten clients" (Work)', 'Add Ishaan to your people (client, in touch every 14 days)']);
    expect(r.problems).toEqual(['There is no item 9; the list runs 1 to 3.']);
    expect(pending().map((p) => p.summary)).toEqual(['Set daily targets: 9,000 steps']);
    expect(await db.goals.count()).toBe(1);
    expect((await profileRepo.get())?.settings.targets).toBeUndefined();
    expect(kept.filter((k) => k.shelf === 'game').map((k) => k.text)).toHaveLength(2);

    const no = await runDecide(host, { yes: false, items: [1] });
    expect(no.dropped).toEqual(['Set daily targets: 9,000 steps']);
    expect(pending()).toEqual([]);
  });

  it('only applies items proposed before this message, and says which wait', async () => {
    const { host, pending } = makeHost();
    await runPropose(host, { changes: [{ kind: 'add_goal', title: 'A', pillar: 'Work' }] });
    host.turn = 2;
    await runPropose(host, { changes: [{ kind: 'add_goal', title: 'B', pillar: 'Work' }] });
    const r = await runDecide(host, { yes: true });
    expect(r.applied).toEqual(['Add the goal "A" (Work)']);
    expect(r.problems?.[0]).toMatch(/Item 2 was proposed in this answer/);
    expect(pending().map((p) => p.summary)).toEqual(['Add the goal "B" (Work)']);
  });

  it('takes an item off the list before applying it, and puts it back when applying fails', async () => {
    const gym = await addRoutine('Gym');
    const { host, pending } = makeHost();
    await runPropose(host, { changes: [{ kind: 'update_routine', name: 'Gym', weight: 5 }, { kind: 'add_goal', title: 'A', pillar: 'Work' }] });
    // The routine is archived from the editor before the yes.
    await routineRepo.update(gym.id, { archived: true });
    host.turn = 2;
    const first = runDecide(host, { yes: true });
    // A second decide in the same round finds nothing left to apply twice.
    await expect(runDecide(host, { yes: true })).rejects.toThrow(/Nothing is waiting|Nothing proposed/);
    const r = await first;
    expect(r.applied).toEqual(['Add the goal "A" (Work)']);
    expect(r.failed?.[0]).toMatch(/no longer in the game. It is still waiting/);
    expect(pending().map((p) => p.change.kind)).toEqual(['update_routine']);
    expect(await db.goals.count()).toBe(1);
  });

  it('refuses a decide without yes, and items that are all out of range', async () => {
    const { host } = makeHost();
    await runPropose(host, { changes: [{ kind: 'add_goal', title: 'A', pillar: 'Work' }] });
    host.turn = 2;
    await expect(runDecide(host, {})).rejects.toThrow(/yes: true/);
    await expect(runDecide(host, { yes: true, items: [4] })).rejects.toThrow(/no item 4/);
  });
});

describe('decide numbers against the list the prompt showed', () => {
  /** Four goals proposed in one message, then the prompt of the next message numbers them 1 to 4. */
  async function fourWaiting() {
    const h = makeHost({ turn: 1 });
    await runPropose(h.host, {
      changes: ['A', 'B', 'C', 'D'].map((t) => ({ kind: 'add_goal', title: `${t} goal`, pillar: 'Work' })),
    });
    h.host.turn = 2;
    h.host.promptPending = h.pending().map((p) => p.id);
    return h;
  }
  const titles = async () => (await db.goals.toArray()).map((g) => g.title).sort();
  const left = (h: ReturnType<typeof makeHost>) => h.pending().map((p) => p.summary.replace(/^Add the goal "(\w) goal".*$/, '$1'));

  it('"yes to 1 and 3, not 2" as two calls, apply first: D is never touched', async () => {
    const h = await fourWaiting();
    const r1 = await runDecide(h.host, { yes: true, items: [1, 3] });
    expect(r1.applied).toHaveLength(2);
    expect(r1.waiting).toEqual(['2. Add the goal "B goal" (Work)', '4. Add the goal "D goal" (Work)']);
    const r2 = await runDecide(h.host, { yes: false, items: [2] });
    expect(r2.dropped).toEqual(['Add the goal "B goal" (Work)']);
    expect(await titles()).toEqual(['A goal', 'C goal']);
    expect(left(h)).toEqual(['D']);
  });

  it('"no to 2, then yes to 1 and 3": still A and C, never D', async () => {
    const h = await fourWaiting();
    await runDecide(h.host, { yes: false, items: [2] });
    const r = await runDecide(h.host, { yes: true, items: [1, 3] });
    expect(r.applied).toEqual(['Add the goal "A goal" (Work)', 'Add the goal "C goal" (Work)']);
    expect(await titles()).toEqual(['A goal', 'C goal']);
    expect(left(h)).toEqual(['D']);
  });

  it('one call carries both: apply [1, 3], drop [2]', async () => {
    const h = await fourWaiting();
    const r = await runDecide(h.host, { apply: [1, 3], drop: [2] });
    expect(r.applied).toHaveLength(2);
    expect(r.dropped).toEqual(['Add the goal "B goal" (Work)']);
    expect(r.waiting).toEqual(['4. Add the goal "D goal" (Work)']);
    expect(await titles()).toEqual(['A goal', 'C goal']);
    // yes and no given as lists mean the same.
    const g = await fourWaiting();
    await runDecide(g.host, { yes: [4], no: [1] });
    expect(left(g)).toEqual(['B', 'C']);
  });

  it('apply "all" except what is dropped, and a number named on both sides waits', async () => {
    const h = await fourWaiting();
    const r = await runDecide(h.host, { apply: 'all', drop: [2, 3], items: [] });
    expect(r.dropped).toHaveLength(2);
    expect(await titles()).toEqual(['A goal', 'D goal']);
    const g = await fourWaiting();
    const both = await runDecide(g.host, { apply: [1, 2], drop: [2] });
    expect(both.problems).toEqual(['Item 2 was both applied and dropped, so it was left waiting: ask which.']);
    expect(left(g)).toEqual(['B', 'C', 'D']);
  });

  it('a press of Apply or Drop while the answer is written shifts nothing; the gone item is reported by number', async () => {
    const h = await fourWaiting();
    // The player drops A with the button: the live list is now B, C, D.
    h.host.setPending(h.pending().slice(1));
    const r = await runDecide(h.host, { apply: [1, 3] });
    expect(r.applied).toEqual(['Add the goal "C goal" (Work)']);
    expect(r.problems).toEqual(['Item 1 is no longer waiting (applied or dropped already), so it was skipped.']);
    expect(await titles()).toEqual(['C goal']);
    expect(left(h)).toEqual(['B', 'D']);
  });

  it('a failed item goes back to its place, and the numbers after it stay', async () => {
    const gym = await addRoutine('Gym');
    const h = makeHost({ turn: 1 });
    await runPropose(h.host, {
      changes: [
        { kind: 'add_goal', title: 'A goal', pillar: 'Work' },
        { kind: 'update_routine', name: 'Gym', weight: 5 },
        { kind: 'add_goal', title: 'C goal', pillar: 'Work' },
      ],
    });
    h.host.turn = 2;
    h.host.promptPending = h.pending().map((p) => p.id);
    await routineRepo.update(gym.id, { archived: true });
    const r = await runDecide(h.host, { apply: [2] });
    expect(r.failed?.[0]).toMatch(/still waiting/);
    expect(h.pending().map((p) => p.change.kind)).toEqual(['add_goal', 'update_routine', 'add_goal']);
    const r2 = await runDecide(h.host, { apply: [3] });
    expect(r2.applied).toEqual(['Add the goal "C goal" (Work)']);
  });

  it('proposals made in the answer are numbered after the list and cannot be applied in it', async () => {
    const h = await fourWaiting();
    // Earlier in this answer, item 1 was applied: the new proposal is still 5, not 4.
    await runDecide(h.host, { apply: [1] });
    const p = await runPropose(h.host, { kind: 'add_goal', title: 'E goal', pillar: 'Work' });
    expect(p.proposed).toEqual(['5. Add the goal "E goal" (Work)']);
    const r = await runDecide(h.host, { apply: [4, 5] });
    expect(r.applied).toEqual(['Add the goal "D goal" (Work)']);
    expect(r.problems).toEqual(["Item 5 was proposed in this answer, so it waits for the player's next message."]);
    // Dropping one made in this answer is fine.
    const d = await runDecide(h.host, { drop: [5] });
    expect(d.dropped).toEqual(['Add the goal "E goal" (Work)']);
  });

  it('without a snapshot the numbers follow the live list, as before', async () => {
    const h = makeHost({ turn: 1 });
    await runPropose(h.host, { changes: ['A', 'B', 'C'].map((t) => ({ kind: 'add_goal', title: `${t} goal`, pillar: 'Work' })) });
    h.host.turn = 2;
    await runDecide(h.host, { yes: false, items: [1] });
    await runDecide(h.host, { yes: true, items: [1] });
    expect(await titles()).toEqual(['B goal']);
  });

  it('refuses a decide that chooses nothing, and apply all with drop all', async () => {
    const h = await fourWaiting();
    await expect(runDecide(h.host, { items: [1] })).rejects.toThrow(/apply \[numbers\]/);
    await expect(runDecide(h.host, { apply: 'all', drop: 'all' })).rejects.toThrow(/cannot both/);
    await expect(runDecide(h.host, { apply: [9] })).rejects.toThrow(/no item 9; the list runs 1 to 4/);
  });
});

describe('fresh_start in a batch', () => {
  it('applies first wherever it is listed, and leaves what the batch adds', async () => {
    await addRoutine('Old gym');
    await addGoal('Old goal');
    const h = makeHost({ turn: 1 });
    await runPropose(h.host, {
      changes: [
        { kind: 'add_goal', title: 'New goal', pillar: 'Work' },
        { kind: 'add_routine', name: 'Swim', pillar: 'Body', goal: 'New goal' },
        { kind: 'fresh_start' },
      ],
    });
    h.host.turn = 2;
    const r = await runDecide(h.host, { yes: true });
    expect(r.failed).toBeUndefined();
    expect(r.applied?.[0]).toMatch(/^Archive 1 routine and park 1 goal/);
    expect((await routineRepo.listActive()).map((x) => x.name)).toEqual(['Swim']);
    expect((await db.goals.toArray()).filter((g) => g.status === 'active').map((g) => g.title)).toEqual(['New goal']);
  });

  it('applied last by hand (the Apply all button), it still retires only what existed when it was proposed', async () => {
    await addRoutine('Old gym');
    const fresh = ok(parseChange({ kind: 'fresh_start' }, await ctx()));
    await new Promise((r) => setTimeout(r, 5));
    await applyChange(ok(parseChange({ kind: 'add_routine', name: 'Swim', pillar: 'Body' }, await ctx())), TEST_DATE);
    await applyChange(fresh, TEST_DATE);
    expect((await routineRepo.listActive()).map((x) => x.name)).toEqual(['Swim']);
  });

  it('inApplyOrder puts a fresh start first and keeps the rest in order', () => {
    const list = ['add_goal', 'fresh_start', 'add_routine'].map((kind) => ({ change: { kind } as Change }));
    expect(inApplyOrder(list).map((x) => x.change.kind)).toEqual(['fresh_start', 'add_goal', 'add_routine']);
  });
});

describe('goals named by id (T1)', () => {
  it('add_milestone takes the goal id in goal, goalId or id, and add_routine and update_routine in goal', async () => {
    const g = await addGoal('Run a marathon', 'BODY');
    const c = await ctx();
    for (const key of ['goal', 'goalId', 'id']) {
      const m = ok(parseChange({ kind: 'add_milestone', [key]: g.id, title: 'Half' }, c));
      expect(m).toMatchObject({ goalId: g.id, goal: 'Run a marathon' });
    }
    expect(ok(parseChange({ kind: 'add_milestone', goal: 'run a marathon', title: 'Half' }, c))).toMatchObject({ goalId: g.id });
    expect(ok(parseChange({ kind: 'add_routine', name: 'Long run', pillar: 'Body', goal: g.id }, c))).toMatchObject({ goalId: g.id });
    expect(ok(parseChange({ kind: 'add_routine', name: 'Long run', pillar: 'Body', goalId: g.id }, c))).toMatchObject({ goalId: g.id });
    await addRoutine('Gym');
    const u = ok(parseChange({ kind: 'update_routine', name: 'Gym', goal: g.id }, await ctx()));
    expect(u).toMatchObject({ set: { goalId: g.id } });
    const parked = await addGoal('Old', 'MIND', 'paused');
    expect(parseChange({ kind: 'add_milestone', goal: parked.id, title: 'X' }, await ctx())).toMatch(/parked, not active/);
    expect(parseChange({ kind: 'add_milestone', title: 'X' }, c)).toMatch(/title or id/);
  });
});

describe('set_timetable needs its entries (T2)', () => {
  it('refuses missing entries, and empty entries without days', async () => {
    const c = await ctx();
    expect(parseChange({ kind: 'set_timetable' }, c)).toMatch(/needs entries/);
    expect(parseChange({ kind: 'set_timetable', entries: 'none' }, c)).toMatch(/needs entries/);
    expect(parseChange({ kind: 'set_timetable', entries: [] }, c)).toMatch(/clear the whole timetable/);
    expect(parseChange({ kind: 'set_timetable', entries: [], days: ['funday'] }, c)).toMatch(/not a weekday/);
    expect(summarizeChange(ok(parseChange({ kind: 'set_timetable', entries: [], days: ['sat', 0] }, c)))).toBe('Clear Sunday, Saturday from today on');
  });

  it('keeps teacher and code, and reads H:MM', async () => {
    const c = ok(parseChange({ kind: 'set_timetable', entries: [{ day: 1, start: '9:00', end: '10:00', title: 'OS', teacher: 'Dr Rao', code: 'CS301' }] }, await ctx()));
    expect(c).toMatchObject({ entries: [{ start: '09:00', end: '10:00', teacher: 'Dr Rao', code: 'CS301' }] });
  });
});

describe('values out of range are refused, not guessed (T4)', () => {
  it('add_routine refuses a bad weight, sub-stat, window or day, like update_routine', async () => {
    const c = await ctx();
    expect(parseChange({ kind: 'add_routine', name: 'Gym', pillar: 'Body', weight: 9 }, c)).toMatch(/weight is 1 to 5; 9 is not/);
    expect(parseChange({ kind: 'add_routine', name: 'Gym', pillar: 'Body', weight: 0 }, c)).toMatch(/weight is 1 to 5/);
    expect(parseChange({ kind: 'add_routine', name: 'Gym', pillar: 'Body', subStat: 'Charisma' }, c)).toMatch(/has these sub-stats/);
    expect(parseChange({ kind: 'add_routine', name: 'Gym', pillar: 'Body', window: 'mornings' }, c)).toMatch(/HH:MM-HH:MM/);
    expect(parseChange({ kind: 'add_routine', name: 'Gym', pillar: 'Body', days: ['mon', 'someday'] }, c)).toMatch(/"someday" is not a weekday/);
    expect(ok(parseChange({ kind: 'add_routine', name: 'Gym', pillar: 'Body' }, c))).toMatchObject({ weight: 2, subStat: 'Strength', days: [] });
    await addRoutine('Run');
    expect(parseChange({ kind: 'update_routine', name: 'Run', days: ['xyz'] }, await ctx())).toMatch(/not a weekday/);
  });

  it('set_targets, add_person and add_goal refuse what is out of range', async () => {
    const c = await ctx();
    expect(parseChange({ kind: 'set_targets', targets: { steps: 9000, sleepHours: 30 } }, c)).toMatch(/sleepHours target has to be between 3 and 14/);
    expect(parseChange({ kind: 'set_targets', targets: { carbsG: 2000 } }, c)).toMatch(/carbsG target has to be between 10 and 1000/);
    expect(parseChange({ kind: 'set_targets', targets: { fatG: 2 } }, c)).toMatch(/fatG target has to be between 5 and 400/);
    const macros = ok(parseChange({ kind: 'set_targets', targets: { carbsG: 250.4, fatG: '70' } }, c));
    expect(macros).toEqual({ kind: 'set_targets', targets: { carbsG: 250, fatG: 70 } });
    expect(summarizeChange(macros as Change)).toBe('Set daily targets: 250 g carbs, 70 g fat');
    await applyChange(macros as Change, TEST_DATE);
    expect((await profileRepo.get())?.settings.targets).toMatchObject({ carbsG: 250, fatG: 70 });
    expect(parseChange({ kind: 'add_person', name: 'Ishaan', closeness: 9 }, c)).toMatch(/Closeness is 1 to 5/);
    expect(parseChange({ kind: 'add_person', name: 'Ishaan', contactEveryDays: 0 }, c)).toMatch(/1 to 365/);
    expect(ok(parseChange({ kind: 'add_person', name: 'Ishaan', wantCloser: 'true' }, c))).toMatchObject({ wantCloser: true });
    expect(parseChange({ kind: 'add_goal', title: 'X', pillar: 'Work', targetDate: 'next spring' }, c)).toMatch(/YYYY-MM-DD/);
  });
});

describe('add_person', () => {
  it('refuses someone already in the people', async () => {
    const { personRepo } = await import('@/features/editors/lib/repos');
    await personRepo.create({ name: 'Asha', circle: 'close', closeness: 4, contactEveryDays: 7, wantCloser: false });
    const { host } = makeHost();
    await expect(runPropose(host, { kind: 'add_person', name: 'asha' })).rejects.toThrow(/Asha is already in your people/);
  });
});
