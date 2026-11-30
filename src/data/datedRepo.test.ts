import { beforeEach, describe, expect, it } from 'vitest';
import { resetAll } from './repo';
import { closedDated, datedRepo } from './datedRepo';

beforeEach(async () => {
  await resetAll();
});

describe('closedDated', () => {
  it('lists done and dropped items, most recently closed first, capped', async () => {
    const a = await datedRepo.add({ text: 'A', date: '2026-11-20' });
    const b = await datedRepo.add({ text: 'B', date: '2026-11-21' });
    await datedRepo.add({ text: 'Open', date: '2026-11-22' });
    await datedRepo.setDone(a.id, true);
    await new Promise((r) => setTimeout(r, 5));
    await datedRepo.drop(b.id);
    expect((await closedDated()).map((i) => i.text)).toEqual(['B', 'A']);
    expect(await closedDated(1)).toHaveLength(1);
    await datedRepo.setDone(b.id, false);
    expect((await closedDated()).map((i) => i.text)).toEqual(['A']);
  });
});
