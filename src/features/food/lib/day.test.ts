import { describe, expect, it } from 'vitest';
import type { Food, Meal } from '@/data/types';
import { dayTotals, fitting, leftText, measures, missingText, readNumber, weekAverages, weekRows, whole } from './day';

const food = (name: string, nutrition?: Food['nutrition']) => ({ id: name, name, tags: [], nutrition, createdAt: '', updatedAt: '' }) as Food;
const meal = (date: string, nutrition?: Meal['nutrition']) => ({ id: Math.random().toString(), date, slot: 'lunch', foodId: 'x', nutrition, createdAt: '', updatedAt: '' }) as Meal;

describe('measures', () => {
  it('eaten, target, left and how far over', () => {
    const [kcal, protein, carbs] = measures({ kcal: 2300, proteinG: 90 }, { kcal: 2000, proteinG: 120 });
    expect(kcal).toMatchObject({ eaten: 2300, target: 2000, left: -300, fill: 1 });
    expect(leftText(kcal!)).toBe('300 kcal over');
    expect(leftText(protein!)).toBe('30 g left');
    expect(carbs).toMatchObject({ eaten: 0, target: undefined, left: undefined });
    expect(leftText(carbs!)).toBe('');
  });

  it('protein past its target is reached, not over', () => {
    const [, protein] = measures({ proteinG: 130.5 }, { proteinG: 120 });
    expect(leftText(protein!)).toBe('target reached, 10.5 g past');
  });
});

describe('totals and numbers', () => {
  it('counts portions with calories and says how many have none', () => {
    const t = dayTotals([{ nutrition: { kcal: 100 } }, { nutrition: { proteinG: 3 } }, {}]);
    expect(t).toMatchObject({ portions: 3, counted: 1 });
    expect(missingText(t)).toBe('2 portions have no calories yet.');
    expect(missingText(dayTotals([{ nutrition: { kcal: 1 } }]))).toBe('');
  });

  it('groups in the Indian way and reads typed numbers', () => {
    expect(whole(1250000)).toBe('12,50,000');
    expect(readNumber(' 12,5 ')).toBe(12.5);
    expect(readNumber('')).toBeUndefined();
    expect(readNumber('abc')).toBeNull();
    expect(readNumber('-3')).toBeNull();
  });
});

describe('what fits', () => {
  const foods = [
    food('Protein shake', { kcal: 150, proteinG: 25 }),
    food('Paneer wrap', { kcal: 450, proteinG: 22 }),
    food('Eggs, toast', { kcal: 300, proteinG: 18 }),
    food('Big biryani', { kcal: 900, proteinG: 40 }),
    food('No numbers'),
    food('No protein', { kcal: 100 }),
  ];
  it('keeps what fits the calories left and ranks by protein per calorie', () => {
    expect(fitting(foods, 500).map((f) => f.name)).toEqual(['Protein shake', 'Eggs, toast', 'Paneer wrap']);
    expect(fitting(foods, 300).map((f) => f.name)).toEqual(['Protein shake', 'Eggs, toast']);
    expect(fitting(foods, 200).map((f) => f.name)).toEqual(['Protein shake']);
    expect(fitting(foods, 100)).toEqual([]);
    expect(fitting(foods, 0)).toEqual([]);
    expect(fitting(foods, -50)).toEqual([]);
  });
  it('shows at most three', () => {
    expect(fitting(foods, 5000)).toHaveLength(3);
  });
});

describe('the week', () => {
  it('seven days ending at the day, and averages over logged days only', () => {
    const rows = weekRows([meal('2026-11-26', { kcal: 800, proteinG: 40 }), meal('2026-11-26', { kcal: 400 }), meal('2026-11-24', { kcal: 1000, proteinG: 20 }), meal('2026-11-20', {}), meal('2026-11-19', { kcal: 9 })], '2026-11-26');
    expect(rows.map((r) => r.date)).toEqual(['2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26']);
    expect(rows[0]).toMatchObject({ portions: 1, kcal: undefined });
    expect(rows[6]).toMatchObject({ portions: 2, kcal: 1200, proteinG: 40 });
    expect(weekAverages(rows)).toEqual({ days: 2, kcal: 1100, proteinG: 30 });
    expect(weekAverages(weekRows([], '2026-11-26'))).toEqual({ days: 0 });
  });
});
