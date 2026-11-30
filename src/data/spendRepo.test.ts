import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { resetAll } from './repo';
import { SPEND_MAX, cleanAmount, monthRange, shiftMonth, spendRepo } from './spendRepo';

beforeEach(async () => {
  await resetAll();
});

describe('spendRepo', () => {
  it('adds a line tidied, and refuses a bad amount', async () => {
    const row = await spendRepo.add({ date: '2026-11-28', amount: 450.456, category: '  Food  ', text: ' lunch ' });
    expect(row).toMatchObject({ amount: 450.46, kind: 'out', category: 'food', text: 'lunch' });
    await expect(spendRepo.add({ date: '2026-11-28', amount: 0 })).rejects.toThrow(/above 0/);
    await expect(spendRepo.add({ date: '2026-11-28', amount: SPEND_MAX + 1 })).rejects.toThrow();
    expect(await db.spends.count()).toBe(1);
  });

  it('reads amounts as he might write them', () => {
    expect(cleanAmount('₹1,250')).toBe(1250);
    expect(cleanAmount(-5)).toBeUndefined();
    expect(cleanAmount('abc')).toBeUndefined();
    expect(cleanAmount(true)).toBeUndefined();
    expect(cleanAmount(SPEND_MAX)).toBe(SPEND_MAX);
  });

  it('updates, removes and restores', async () => {
    const row = await spendRepo.add({ date: '2026-11-28', amount: 100, category: 'fuel' });
    const next = await spendRepo.update(row.id, { amount: 120, category: '', kind: 'in' });
    expect(next).toMatchObject({ amount: 120, kind: 'in', category: undefined });
    await expect(spendRepo.update(row.id, { amount: -1 })).rejects.toThrow();
    const gone = await spendRepo.remove(row.id);
    expect(await spendRepo.forDay('2026-11-28')).toEqual([]);
    await spendRepo.restore(gone!);
    expect((await spendRepo.forDay('2026-11-28'))[0]?.amount).toBe(120);
  });

  it('totals a month by category, ignoring other months', async () => {
    await spendRepo.add({ date: '2026-11-01', amount: 300, category: 'food' });
    await spendRepo.add({ date: '2026-11-30', amount: 500, category: 'fuel' });
    await spendRepo.add({ date: '2026-11-15', amount: 250, category: 'food' });
    await spendRepo.add({ date: '2026-11-15', amount: 40 });
    await spendRepo.add({ date: '2026-11-20', amount: 25000, kind: 'in', category: 'client' });
    await spendRepo.add({ date: '2026-12-01', amount: 999, category: 'food' });
    const t = await spendRepo.monthTotals('2026-11');
    expect(t).toMatchObject({ out: 1090, in: 25000, lines: 5 });
    expect(t.categories).toEqual([
      { category: 'food', amount: 550 },
      { category: 'fuel', amount: 500 },
      { category: 'other', amount: 40 },
    ]);
    expect((await spendRepo.between('2026-11-15', '2026-11-15')).length).toBe(2);
  });

  it('knows the edges of a month', () => {
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(monthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  });
});
