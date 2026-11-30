import { beforeEach, describe, expect, it } from 'vitest';
import { profileRepo, resetAll, routineRepo } from '@/data/repo';
import { runDecide, runPropose } from './commands';
import { PENDING_KEY, PENDING_MAX_AGE_MS, readStoredPending, restorePending, savePending } from './pendingStore';
import { makeHost } from './testHost';

const GAME = '2026-11-01T00:00:00.000Z';

beforeEach(async () => {
  await resetAll();
  localStorage.clear();
  await profileRepo.ensure('Jai');
});

async function proposeTwo() {
  const h = makeHost({ turn: 3 });
  await runPropose(h.host, {
    changes: [
      { kind: 'add_goal', title: 'Ten clients', pillar: 'Work' },
      { kind: 'add_routine', name: 'Cold email', pillar: 'Work', weight: 2, goal: 'Ten clients' },
    ],
  });
  return h;
}

describe('proposals kept over a reload', () => {
  it('stores what Claude sent and parses it back into the same proposals, with turn 0', async () => {
    const h = await proposeTwo();
    savePending(h.pending(), GAME, h.host.now.getTime());
    const back = await restorePending(GAME, h.host.now.getTime() + 60_000);
    expect(back.map((p) => p.summary)).toEqual(h.pending().map((p) => p.summary));
    expect(back.map((p) => p.id)).toEqual(h.pending().map((p) => p.id));
    expect(back.every((p) => p.turn === 0)).toBe(true);
  });

  it('a yes in the first message after the reload applies them', async () => {
    const h = await proposeTwo();
    savePending(h.pending(), GAME, h.host.now.getTime());
    const back = await restorePending(GAME, h.host.now.getTime());
    const after = makeHost({ turn: 1 });
    after.host.setPending(back);
    const r = await runDecide(after.host, { yes: true });
    expect(r.applied).toHaveLength(2);
    expect((await routineRepo.listActive()).map((x) => x.name)).toEqual(['Cold email']);
  });

  it('drops entries older than three days', async () => {
    const h = await proposeTwo();
    const t = h.host.now.getTime();
    savePending(h.pending(), GAME, t);
    expect(readStoredPending(GAME, t + PENDING_MAX_AGE_MS - 1000)).toHaveLength(2);
    expect(readStoredPending(GAME, t + PENDING_MAX_AGE_MS + 1000)).toEqual([]);
  });

  it('drops an entry that no longer parses against the game, and keeps the rest', async () => {
    const h = makeHost({ turn: 1 });
    await runPropose(h.host, { changes: [{ kind: 'add_routine', name: 'Swim', pillar: 'Body' }, { kind: 'add_goal', title: 'Fit', pillar: 'Body' }] });
    savePending(h.pending(), GAME, h.host.now.getTime());
    // Since then a routine of that name was made by hand: adding it again is refused.
    await routineRepo.create({ name: 'Swim', pillar: 'BODY', subStat: 'Strength', weight: 2, days: [], upside: '', cost: '', streak: 0, shields: 1, archived: false, sortOrder: 0 });
    const back = await restorePending(GAME, h.host.now.getTime());
    expect(back.map((p) => p.change.kind)).toEqual(['add_goal']);
  });

  it('ignores storage that is broken, empty, tampered or from another game', async () => {
    const h = await proposeTwo();
    const t = h.host.now.getTime();
    localStorage.setItem(PENDING_KEY, '{not json');
    expect(readStoredPending(GAME, t)).toEqual([]);
    localStorage.setItem(PENDING_KEY, '');
    expect(readStoredPending(GAME, t)).toEqual([]);
    localStorage.setItem(PENDING_KEY, JSON.stringify({ items: [{ id: 'x', raw: { kind: 'nonsense' }, at: t }, { id: 'y', at: t }, 'z'] }));
    expect(await restorePending(GAME, t)).toEqual([]);
    savePending(h.pending(), GAME, t);
    expect(readStoredPending('another game', t)).toEqual([]);
  });

  it('clears storage when nothing is waiting', async () => {
    const h = await proposeTwo();
    savePending(h.pending(), GAME);
    savePending([], GAME);
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
  });
});
