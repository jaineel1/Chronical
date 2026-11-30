import { beforeEach, describe, expect, it } from 'vitest';
import { datedRepo } from '@/data/datedRepo';
import { db } from '@/data/db';
import { profileRepo, resetAll } from '@/data/repo';
import { todoRepo } from '@/data/todoRepo';
import type { PartRun } from '@/features/console/partTypes';
import type { Raw } from '@/features/console/raw';
import { CONTEXT_MAX, todosNote, todosPart } from './part';
import { groupsOf } from './lib';

const today = '2026-11-30';
const noon = new Date(`${today}T12:00:00`);

function runner() {
  const kept: string[] = [];
  const problems: string[] = [];
  const run: PartRun = { date: today, now: noon, keep: (t) => kept.push(t), problem: (t) => problems.push(t) };
  return { kept, problems, plan: (i: Raw) => todosPart.run!.plan!(i, run), log: (i: Raw) => todosPart.run!.log!(i, run) };
}
const look = (input: Raw) => todosPart.looks!.todos!(input, { date: today });
const context = () => todosPart.context!({ date: today, now: noon });

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('budgets', () => {
  it('stays inside the round 10 limits', () => {
    const bytes = JSON.stringify(todosPart.fields!.plan).length + JSON.stringify(todosPart.fields!.log).length;
    expect(bytes).toBeLessThanOrEqual(350);
    expect(todosPart.rules!.body.length).toBeLessThanOrEqual(500);
    expect(todosPart.toolNotes!.length).toBeLessThanOrEqual(400);
    expect(todosPart.space!.rules.length).toBeLessThanOrEqual(700);
  });
});

describe('plan todos', () => {
  it('does nothing without its field', async () => {
    const r = runner();
    await r.plan({ date: 'today', blocks: [] });
    await r.log({ notes: ['x'] });
    expect([r.kept, r.problems]).toEqual([[], []]);
  });

  it('adds to-dos with due, list and priority, as Claude', async () => {
    const r = runner();
    await r.plan({ todos: [{ text: 'Buy printer ink', due: 'tomorrow', list: 'Errands', priority: 1 }, { text: 'Call mum' }] });
    expect(r.problems).toEqual([]);
    expect(r.kept).toEqual(['Buy printer ink, errands, due tomorrow, must', 'Call mum']);
    expect((await todoRepo.open())[0]).toMatchObject({ text: 'Buy printer ink', due: '2026-12-01', list: 'errands', priority: 1, by: 'claude' });
  });

  it('refuses bad input with a sentence and keeps the rest', async () => {
    const r = runner();
    await r.plan({ todos: [{ text: '' }, { text: 'A', due: 'someday' }, { text: 'B', priority: 9 }, { text: 'C' }] });
    expect(r.kept).toEqual(['C']);
    expect(r.problems).toHaveLength(3);
    const r2 = runner();
    await r2.plan({ todos: 'milk' });
    expect(r2.problems[0]).toMatch(/list of objects/);
  });

  it('changes an open twin instead of adding one, and says when nothing changes', async () => {
    await todoRepo.add({ text: 'Buy printer ink' });
    const r = runner();
    await r.plan({ todos: [{ text: 'buy printer ink', list: 'errands', due: '2026-12-04' }] });
    expect(r.kept).toEqual(['Buy printer ink, now by Fri 4 Dec, on errands']);
    await r.plan({ todos: [{ text: 'Buy printer ink' }] });
    expect(r.problems[0]).toMatch(/already on the to-do list/);
    await r.plan({ todos: [{ text: 'Buy printer ink', due: 'none' }] });
    expect((await todoRepo.open())[0]!.due).toBeUndefined();
    expect(await db.todos.count()).toBe(1);
  });

  it('never files what is already in Coming up', async () => {
    await datedRepo.add({ text: 'Pay phone bill', date: '2026-12-02', kind: 'bill' });
    const r = runner();
    await r.plan({ todos: [{ text: 'pay phone bill' }] });
    expect(r.kept).toEqual([]);
    expect(r.problems[0]).toMatch(/Coming up/);
  });

  it('reads at most 20 a call', async () => {
    const r = runner();
    await r.plan({ todos: Array.from({ length: 23 }, (_, i) => ({ text: `Thing ${i}` })) });
    expect(r.kept).toHaveLength(20);
    expect(r.problems[0]).toMatch(/other 3/);
  });
});

describe('log todosDone', () => {
  it('ticks by name, asks between two, and says what is already done', async () => {
    await todoRepo.add({ text: 'Call the bank' });
    await todoRepo.add({ text: 'Call mum' });
    await todoRepo.add({ text: 'Buy printer ink' });
    const r = runner();
    await r.log({ todosDone: ['printer ink', 'call', 'gym bag'] });
    expect(r.kept).toEqual(['Buy printer ink, done']);
    expect(r.problems[0]).toMatch(/"Call mum" or "Call the bank"/);
    expect(r.problems[1]).toMatch(/No open to-do/);
    await r.log({ todosDone: ['ink'] });
    expect(r.problems[2]).toMatch(/already done/);
    const done = await todoRepo.doneSince(today);
    expect(done[0]).toMatchObject({ text: 'Buy printer ink', doneAt: noon.toISOString() });
    const r2 = runner();
    await r2.log({ todosDone: [3, {}] });
    expect(r2.problems[0]).toMatch(/No open to-do is called "3"/);
  });
});

describe('look, context and space', () => {
  it('has no context with nothing open, then counts and the five most urgent', async () => {
    expect(await context()).toBeUndefined();
    await todoRepo.add({ text: 'Renew bike insurance', list: 'errands', due: '2026-11-28', priority: 1 });
    for (const t of ['A', 'B', 'C', 'D', 'E']) await todoRepo.add({ text: t, list: 'college' });
    const c = (await context())!;
    expect(c.startsWith('## To-do\n6 open, 1 due today or late; lists: errands, college.')).toBe(true);
    expect(c).toContain('- Renew bike insurance (errands, 2 days late, must)');
    expect(c).toContain('look todos for the rest');
    expect(c.length).toBeLessThanOrEqual(CONTEXT_MAX);
  });

  it('leaves money out when he asked', async () => {
    await todoRepo.add({ text: 'Pay Rudra ₹4,000 back' });
    const p = (await profileRepo.get())!;
    await db.profile.put({ ...p, settings: { ...p.settings, excludeMoney: true } });
    expect(await context()).not.toContain('4,000');
    expect(await look({ what: 'todos' })).not.toContain('4,000');
  });

  it('looks at the list by group with what was done this week', async () => {
    await todoRepo.add({ text: 'Late one', due: '2026-11-29', list: 'errands' });
    await todoRepo.add({ text: 'Lab file', list: 'college' });
    const { todo } = await todoRepo.add({ text: 'Old one' });
    await todoRepo.setDone(todo.id, true, noon.toISOString());
    const text = await look({ what: 'todos' });
    expect(text).toContain('To-do: 2 open, 1 due today or late.');
    expect(text).toMatch(/Late:\n- Late one \(errands, 1 day late\)/);
    expect(text).toContain('College:\n- Lab file');
    expect(text).toContain('Done in the last 7 days: Old one.');
    expect(await look({ what: 'todos', query: 'all' })).toContain('Done (latest 30): Old one.');
  });

  it('notes what is on the screen', async () => {
    expect(await todosNote('/todos', { date: today })).toBe('The to-do list is empty.');
    await todoRepo.add({ text: 'Milk', list: 'errands' });
    await todoRepo.add({ text: 'Someday thing' });
    expect(await todosNote('/todos', { date: today })).toBe('On screen: 2 open (errands 1, no list 1); 0 done this week.');
  });

  it('groups late first, then lists by name, no list last', async () => {
    await todoRepo.add({ text: 'x' });
    await todoRepo.add({ text: 'y', list: 'errands', due: '2026-11-01' });
    await todoRepo.add({ text: 'z', list: 'college' });
    await todoRepo.add({ text: 'w', list: 'errands' });
    expect(groupsOf(await todoRepo.open(), today).map((g) => [g.title, g.items.map((t) => t.text).join('')])).toEqual([
      ['Late', 'y'],
      ['College', 'z'],
      ['Errands', 'w'],
      ['No list', 'x'],
    ]);
  });
});
