import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/data/db';
import { profileRepo, resetAll } from '@/data/repo';
import { spendRepo } from '@/data/spendRepo';
import type { PartRun } from '@/features/console/partTypes';
import type { Raw } from '@/features/console/raw';
import { KEPT_OUT, MONEY_RULES, MONEY_SPACE_RULES, moneyPart } from './part';
import { rupees } from './lib';

const today = '2026-11-29';
const noon = new Date(`${today}T12:00:00`);

function runner() {
  const kept: string[] = [];
  const problems: string[] = [];
  const run: PartRun = { date: today, now: noon, keep: (t) => kept.push(t), problem: (t) => problems.push(t) };
  return { kept, problems, go: (input: Raw) => moneyPart.run!.log!(input, run) };
}
const look = (input: Raw) => moneyPart.looks!.money!(input, { date: today });
const context = () => moneyPart.context!({ date: today, now: noon });

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('budgets', () => {
  it('stays inside its sizes', () => {
    expect(JSON.stringify(moneyPart.fields!.log).length).toBeLessThanOrEqual(350);
    expect(MONEY_RULES.length).toBeLessThanOrEqual(500);
    expect(moneyPart.toolNotes!.length).toBeLessThanOrEqual(400);
    expect(MONEY_SPACE_RULES.length).toBeLessThanOrEqual(700);
  });
});

describe('rupees', () => {
  it('groups digits the Indian way', () => {
    expect(rupees(125000)).toBe('₹1,25,000');
    expect(rupees(450.5)).toBe('₹450.5');
  });
});

describe('log spends', () => {
  it('does nothing without its field', async () => {
    const r = runner();
    await r.go({ notes: ['x'] });
    expect([r.kept, r.problems]).toEqual([[], []]);
  });

  it('keeps good lines as Claude, category lower case', async () => {
    const r = runner();
    await r.go({ spends: [{ amount: 450, text: 'Lunch', category: 'Food' }, { amount: '25000', kind: 'in', category: 'client', date: 'yesterday' }] });
    expect(r.problems).toEqual([]);
    expect(r.kept).toEqual(['out ₹450 food, Lunch', 'in ₹25,000 client (Sat 28 Nov)']);
    const rows = await db.spends.toArray();
    expect(rows.every((s) => s.by === 'claude')).toBe(true);
    expect(rows.find((s) => s.kind === 'in')?.date).toBe('2026-11-28');
  });

  it('refuses bad amounts, future days and bad dates, and says so', async () => {
    const r = runner();
    await r.go({ spends: [{ amount: -20 }, { amount: 20_000_000 }, { text: 'chai' }, { amount: 'lots' }, { amount: 50, date: 'tomorrow' }, { amount: 60, date: 'soon' }] });
    expect(r.kept).toEqual([]);
    expect(r.problems).toHaveLength(6);
    expect(r.problems[0]).toMatch(/-20 is not a number of rupees/);
    expect(r.problems[4]).toMatch(/has not happened yet/);
    expect(await db.spends.count()).toBe(0);
  });

  it('reads a bad kind as out and says so, and a non-list as a problem', async () => {
    const r = runner();
    await r.go({ spends: { amount: 30, kind: 'spent' } });
    expect(r.kept).toEqual(['out ₹30']);
    expect(r.problems[0]).toMatch(/kind is out or in/);
    const r2 = runner();
    await r2.go({ spends: 'five hundred' });
    expect(r2.problems[0]).toMatch(/list of objects/);
  });

  it('does not keep the same line twice when Claude repeats a call', async () => {
    const r = runner();
    await r.go({ spends: [{ amount: 120, category: 'fuel' }] });
    await r.go({ spends: [{ amount: 120, category: 'fuel' }] });
    expect(r.kept).toEqual(['out ₹120 fuel', 'Already kept: out ₹120 fuel']);
    expect(await db.spends.count()).toBe(1);
  });
});

describe('look and context', () => {
  beforeEach(async () => {
    await spendRepo.add({ date: '2026-11-02', amount: 1200, category: 'food' });
    await spendRepo.add({ date: '2026-11-10', amount: 800, category: 'fuel' });
    await spendRepo.add({ date: '2026-11-12', amount: 300, category: 'gym' });
    await spendRepo.add({ date: '2026-11-13', amount: 100, category: 'books' });
    await spendRepo.add({ date: '2026-11-20', amount: 30000, kind: 'in', category: 'client' });
    await spendRepo.add({ date: '2026-10-30', amount: 999, category: 'food' });
  });

  it('look reads this month by default, with totals and lines', async () => {
    const text = await look({ what: 'money' });
    expect(text).toContain('out ₹2,400, in ₹30,000, 5 lines');
    expect(text).toContain('food ₹1,200, fuel ₹800');
    expect(text).not.toContain('999');
    expect(await look({ what: 'money', from: '2026-10-01', to: '2026-10-31' })).toContain('out ₹999');
    await expect(look({ what: 'money', from: 'today', to: 'yesterday' })).rejects.toThrow(/after/);
  });

  it('context is one line with the top three and the budget', async () => {
    await profileRepo.updateSettings({ monthBudget: 2000 });
    const c = await context();
    expect(c).toBe('## Money\nNovember 2026 so far: out ₹2,400, in ₹30,000; most on food ₹1,200, fuel ₹800, gym ₹300; budget ₹2,000, ₹400 over.');
    expect(c!.length).toBeLessThanOrEqual(600);
  });

  it('says nothing when money is kept out', async () => {
    await profileRepo.updateSettings({ excludeMoney: true });
    expect(await context()).toBeUndefined();
    expect(await look({ what: 'money' })).toBe(KEPT_OUT);
    expect(await moneyPart.space!.note!('/money', { date: today, now: noon })).not.toMatch(/₹/);
  });

  it('context is undefined on an empty month', async () => {
    await resetAll();
    await profileRepo.ensure('Jai');
    expect(await context()).toBeUndefined();
  });

  it('the space note names the month open', async () => {
    expect(await moneyPart.space!.note!('/money', { date: today, now: noon })).toContain('this month (November 2026): out ₹2,400');
    expect(await moneyPart.space!.note!('/money/2026-10', { date: today, now: noon })).toContain('last month (October 2026): out ₹999');
  });
});
