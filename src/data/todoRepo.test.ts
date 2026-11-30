import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { resetAll } from './repo';
import { byUrgency, todoRepo } from './todoRepo';

beforeEach(async () => {
  await resetAll();
});

describe('todoRepo', () => {
  it('adds, tidies and dedupes on the words among open ones', async () => {
    const a = await todoRepo.add({ text: '  Call   the bank ', list: ' Errands ', priority: 7, due: 'nope' });
    expect(a.added).toBe(true);
    expect(a.todo).toMatchObject({ text: 'Call the bank', list: 'errands', priority: 3 });
    expect(a.todo.due).toBeUndefined();
    const b = await todoRepo.add({ text: 'call the bank.' });
    expect(b).toMatchObject({ added: false, todo: { id: a.todo.id } });
    await todoRepo.setDone(a.todo.id, true);
    expect((await todoRepo.add({ text: 'Call the bank' })).added).toBe(true);
    expect(await db.todos.count()).toBe(2);
    await expect(todoRepo.add({ text: '   ' })).rejects.toThrow();
  });

  it('sets text, due, list and priority, and clears them', async () => {
    const { todo } = await todoRepo.add({ text: 'Buy ink' });
    await todoRepo.setText(todo.id, ' Buy printer ink ');
    await todoRepo.setDue(todo.id, '2026-12-04');
    await todoRepo.setList(todo.id, 'Errands');
    await todoRepo.setPriority(todo.id, 1);
    expect(await todoRepo.get(todo.id)).toMatchObject({ text: 'Buy printer ink', due: '2026-12-04', list: 'errands', priority: 1 });
    await todoRepo.setDue(todo.id, undefined);
    await todoRepo.setList(todo.id, '');
    const t = await todoRepo.get(todo.id);
    expect(t?.due).toBeUndefined();
    expect(t?.list).toBeUndefined();
  });

  it('removes and restores a row as it was', async () => {
    const { todo } = await todoRepo.add({ text: 'Pick up laundry', list: 'errands' });
    const row = await todoRepo.remove(todo.id);
    expect(await todoRepo.open()).toEqual([]);
    await todoRepo.restore(row!);
    expect((await todoRepo.open())[0]).toMatchObject({ id: todo.id, text: 'Pick up laundry', list: 'errands' });
  });

  it('lists open ones by urgency and done ones since a game day', async () => {
    const late = (await todoRepo.add({ text: 'Late', due: '2026-11-20' })).todo;
    const must = (await todoRepo.add({ text: 'Must', priority: 1 })).todo;
    const later = (await todoRepo.add({ text: 'Soon', due: '2026-12-02' })).todo;
    const meh = (await todoRepo.add({ text: 'Whenever', priority: 3 })).todo;
    expect((await todoRepo.open()).map((t) => t.text)).toEqual(['Late', 'Soon', 'Must', 'Whenever']);
    expect([meh, must].sort(byUrgency)[0]!.text).toBe('Must');
    await todoRepo.setDone(late.id, true, new Date('2026-11-30T10:00:00').toISOString());
    // 02:00 belongs to the day before with the 4 AM rollover.
    await todoRepo.setDone(later.id, true, new Date('2026-11-30T02:00:00').toISOString());
    expect((await todoRepo.doneSince('2026-11-30')).map((t) => t.text)).toEqual(['Late']);
    expect((await todoRepo.doneSince('2026-11-29')).map((t) => t.text)).toEqual(['Late', 'Soon']);
    await todoRepo.setDone(late.id, false);
    expect((await todoRepo.open()).map((t) => t.text)).toContain('Late');
  });
});
