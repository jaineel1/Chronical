import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { pageRepo, writtenAtOf } from './pageRepo';
import { resetAll } from './repo';

beforeEach(async () => {
  await resetAll();
});

describe('pageRepo: when a page was written', () => {
  it('save sets writtenAt; pinning and putting away do not move it', async () => {
    const { page } = await pageRepo.save({ title: 'What I take', body: 'Creatine', by: 'claude' });
    expect(page.writtenAt).toBe(page.createdAt);
    const old = '2026-01-01T10:00:00.000Z';
    await db.pages.put({ ...page, writtenAt: old });
    await pageRepo.update(page.id, { pinned: true, summary: 'Daily.' });
    await pageRepo.archive(page.id);
    await pageRepo.restore(page.id);
    const p = (await pageRepo.get(page.id))!;
    expect(p.writtenAt).toBe(old);
    expect(p.updatedAt > old).toBe(true);
    await pageRepo.update(page.id, { body: 'Creatine 5 g' });
    expect((await pageRepo.get(page.id))!.writtenAt).not.toBe(old);
  });

  it('a row without writtenAt reads its updatedAt, and the list orders by written', async () => {
    const a = await pageRepo.save({ title: 'A', body: 'a', by: 'claude' });
    const b = await pageRepo.save({ title: 'B', body: 'b', by: 'claude' });
    const { writtenAt: _w, ...bare } = a.page;
    await db.pages.put({ ...bare, updatedAt: '2030-01-01T00:00:00.000Z' });
    expect(writtenAtOf((await pageRepo.get(a.page.id))!)).toBe('2030-01-01T00:00:00.000Z');
    await db.pages.put({ ...b.page, writtenAt: '2020-01-01T00:00:00.000Z', updatedAt: '2031-01-01T00:00:00.000Z' });
    expect((await pageRepo.list()).map((p) => p.title)).toEqual(['A', 'B']);
  });
});

describe('pageRepo.edit', () => {
  it('saves his edit as his, and clears a summary he emptied', async () => {
    const { page } = await pageRepo.save({ title: 'Training program', body: 'Dips', summary: 'Split.', area: 'body', by: 'claude' });
    const p = await pageRepo.edit(page.id, { title: ' Training  program ', body: 'Incline press\r\n', summary: ' ', area: 'body' });
    expect(p).toMatchObject({ title: 'Training program', body: 'Incline press', summary: undefined, area: 'body', by: 'you' });
  });

  it('refuses an empty title or body, a gone page and a title another page has', async () => {
    const { page } = await pageRepo.save({ title: 'A', body: 'a', by: 'claude' });
    await pageRepo.save({ title: 'B', body: 'b', by: 'claude' });
    await expect(pageRepo.edit(page.id, { title: ' ', body: 'x' })).rejects.toThrow('title');
    await expect(pageRepo.edit(page.id, { title: 'A', body: ' ' })).rejects.toThrow('Write something');
    await expect(pageRepo.edit(page.id, { title: 'b', body: 'x' })).rejects.toThrow('already a page called B');
    await expect(pageRepo.edit('nope', { title: 'C', body: 'x' })).rejects.toThrow('not here');
  });
});
