import { beforeEach, describe, expect, it } from 'vitest';
import { cardRepo } from './cardRepo';
import { datedRepo } from './datedRepo';
import { pageRepo } from './pageRepo';
import { exportBackup, importBackup, resetAll } from './repo';
import { trackerRepo } from './trackerRepo';

beforeEach(async () => {
  await resetAll();
});

describe('datedRepo', () => {
  it('lists in date order, timed before untimed on a day, and splits what is owed into overdue and ahead', async () => {
    await datedRepo.add({ text: 'Exam', date: '2026-12-07', kind: 'exam', time: '09:30', hoursLeft: 18 });
    await datedRepo.add({ text: 'Bill', date: '2026-11-28', kind: 'bill' });
    await datedRepo.add({ text: 'Call', date: '2026-11-28', time: '10:00' });
    const late = await datedRepo.add({ text: 'References', date: '2026-11-23', kind: 'follow-up' });
    expect((await datedRepo.list()).map((i) => i.text)).toEqual(['References', 'Call', 'Bill', 'Exam']);
    expect((await datedRepo.list({ from: '2026-11-28', to: '2026-11-30' })).map((i) => i.text)).toEqual(['Call', 'Bill']);
    const owed = await datedRepo.owed('2026-11-25');
    expect(owed.overdue.map((i) => i.text)).toEqual(['References']);
    expect(owed.ahead).toHaveLength(3);
    await datedRepo.setDone(late.id, true);
    expect((await datedRepo.owed('2026-11-25')).overdue).toHaveLength(0);
    expect(await datedRepo.list({ open: true })).toHaveLength(3);
    expect(await datedRepo.list()).toHaveLength(4);
  });

  it('drops without deleting, and done brings a dropped item back as done', async () => {
    const item = await datedRepo.add({ text: 'Meetup', date: '2026-11-30' });
    expect(item.kind).toBe('other');
    const dropped = await datedRepo.drop(item.id);
    expect(dropped?.droppedAt).toBeTruthy();
    expect(await datedRepo.list({ open: true })).toHaveLength(0);
    const done = await datedRepo.setDone(item.id, true);
    expect(done?.doneAt).toBeTruthy();
    expect(done?.droppedAt).toBeUndefined();
    const reopened = await datedRepo.setDone(item.id, false);
    expect(reopened?.doneAt).toBeUndefined();
  });

  it('refuses an item with no text or no date', async () => {
    await expect(datedRepo.add({ text: ' ', date: '2026-11-30' })).rejects.toThrow('what it is');
    await expect(datedRepo.add({ text: 'x', date: 'soon' })).rejects.toThrow('date');
  });
});

describe('pageRepo', () => {
  it('rewrites the page that has the title instead of making a second one', async () => {
    const first = await pageRepo.save({ title: 'Training program', body: 'Push, pull, legs.', summary: 'The split.', area: 'body', by: 'claude' });
    const again = await pageRepo.save({ title: '  training   PROGRAM ', body: 'Upper, lower.', by: 'you' });
    expect(first.created).toBe(true);
    expect(again.created).toBe(false);
    expect(again.page.id).toBe(first.page.id);
    expect(again.page).toMatchObject({ body: 'Upper, lower.', summary: 'The split.', area: 'body', by: 'you' });
    expect(await pageRepo.list()).toHaveLength(1);
  });

  it('puts a page away and brings it back, and a rewrite brings it back too', async () => {
    const { page } = await pageRepo.save({ title: 'Money plan', body: 'Save a fifth.', by: 'claude' });
    await pageRepo.archive(page.id);
    expect(await pageRepo.list()).toHaveLength(0);
    expect(await pageRepo.list({ archived: true })).toHaveLength(1);
    await pageRepo.restore(page.id);
    expect(await pageRepo.list()).toHaveLength(1);
    await pageRepo.archive(page.id);
    await pageRepo.save({ title: 'Money plan', body: 'Save a quarter.', by: 'claude' });
    expect((await pageRepo.list()).map((p) => p.body)).toEqual(['Save a quarter.']);
  });

  it('lists pinned pages first, then the latest written', async () => {
    const a = await pageRepo.save({ title: 'A', body: 'a', by: 'claude' });
    await pageRepo.save({ title: 'B', body: 'b', by: 'claude' });
    await pageRepo.update(a.page.id, { pinned: true });
    expect((await pageRepo.list()).map((p) => p.title)[0]).toBe('A');
  });

  it('refuses a page with no title or no text', async () => {
    await expect(pageRepo.save({ title: ' ', body: 'x', by: 'you' })).rejects.toThrow('title');
    await expect(pageRepo.save({ title: 'x', body: ' ', by: 'you' })).rejects.toThrow('text');
  });
});

describe('trackerRepo', () => {
  it('finds a tracker by name whatever the case, fills what it lacks and never writes over what is set', async () => {
    const made = await trackerRepo.ensure({ name: 'Bench press', unit: 'kg' });
    const same = await trackerRepo.ensure({ name: 'bench  PRESS', unit: 'lb', better: 'up', target: 80 });
    expect(made.created).toBe(true);
    expect(same.created).toBe(false);
    expect(same.tracker).toMatchObject({ id: made.tracker.id, unit: 'kg', better: 'up', target: 80 });
    expect(await trackerRepo.list()).toHaveLength(1);
  });

  it('keeps several readings on a day and returns them oldest first within a range', async () => {
    const { tracker } = await trackerRepo.ensure({ name: 'Earned' });
    await trackerRepo.addEntry(tracker.id, { date: '2026-11-20', value: 4000 });
    await trackerRepo.addEntry(tracker.id, { date: '2026-11-10', value: 1500, note: 'logo' });
    await trackerRepo.addEntry(tracker.id, { date: '2026-11-20', value: 2500 });
    expect((await trackerRepo.entries(tracker.id)).map((e) => e.value)).toEqual([1500, 4000, 2500]);
    expect((await trackerRepo.entries(tracker.id, { from: '2026-11-15' })).map((e) => e.value)).toEqual([4000, 2500]);
    await expect(trackerRepo.addEntry(tracker.id, { date: '2026-11-21', value: Number.NaN })).rejects.toThrow('number');
  });
});

describe('cardRepo', () => {
  it('adds cards due today and skips a question the deck already has', async () => {
    const first = await cardRepo.addMany([{ deck: 'OS', front: 'What is a process?', back: 'A program in execution.' }], '2026-11-25');
    const second = await cardRepo.addMany(
      [
        { deck: 'os', front: 'what is a  process?', back: 'Again.' },
        { deck: 'OS', front: 'What is a thread?', back: 'A path of execution inside a process.' },
        { front: '', back: 'No question.' },
      ],
      '2026-11-26',
    );
    expect(first.added).toHaveLength(1);
    expect(second.added.map((c) => c.front)).toEqual(['What is a thread?']);
    expect(second.skipped).toHaveLength(2);
    expect((await cardRepo.due('2026-11-25')).map((c) => c.front)).toEqual(['What is a process?']);
    expect(await cardRepo.due('2026-11-26')).toHaveLength(2);
  });

  it('leaves suspended cards out of what is due', async () => {
    const { added } = await cardRepo.addMany([{ front: 'Q', back: 'A' }], '2026-11-25');
    await cardRepo.put({ ...added[0]!, suspended: true });
    expect(await cardRepo.due('2026-11-30')).toHaveLength(0);
  });
});

describe('backup', () => {
  it('carries dated items, pages, trackers, readings and cards out and back in', async () => {
    await pageRepo.save({ title: 'P', body: 'b', by: 'claude' });
    const { tracker } = await trackerRepo.ensure({ name: 'T' });
    await trackerRepo.addEntry(tracker.id, { date: '2026-11-25', value: 1 });
    await cardRepo.addMany([{ front: 'Q', back: 'A' }], '2026-11-25');
    await datedRepo.add({ text: 'D', date: '2026-11-30' });
    const file = await exportBackup();
    await resetAll();
    await importBackup({ ...file, tables: { ...file.tables, profile: [{ id: 'me', createdAt: 'x', updatedAt: 'x' }] } }, 'replace');
    expect(await pageRepo.list()).toHaveLength(1);
    expect(await trackerRepo.entries(tracker.id)).toHaveLength(1);
    expect(await cardRepo.list()).toHaveLength(1);
    expect(await datedRepo.list()).toHaveLength(1);
  });
});
