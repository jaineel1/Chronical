import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/data/db';
import { foodRepo, mealRepo, profileRepo, resetAll } from '@/data/repo';
import type { PartRun } from '@/features/console/partTypes';
import type { Raw } from '@/features/console/raw';
import { addDays } from '@/lib/dates';
import { foodPart } from './part';

const today = '2026-11-26';

function runner(date = today) {
  const kept: string[] = [];
  const problems: string[] = [];
  const run: PartRun = { date, now: new Date(`${date}T12:00:00`), keep: (t) => kept.push(t), problem: (t) => problems.push(t) };
  return { kept, problems, go: (input: Raw) => foodPart.run!.log!(input, run) };
}
const look = (input: Raw) => foodPart.looks!.food!(input, { date: today });
const context = () => foodPart.context!({ date: today, now: new Date(`${today}T12:00:00`) });

async function eat(name: string, slot: 'breakfast' | 'lunch' | 'dinner' | 'snack', nutrition?: Raw, opts: { date?: string; count?: number; from?: 'claude' | 'you' } = {}) {
  const food = await foodRepo.ensure(name);
  const meal = await mealRepo.addPortion(opts.date ?? today, food, slot, { count: opts.count });
  if (nutrition) await mealRepo.setNutrition(meal.id, nutrition, opts.from ?? 'claude');
  return meal;
}
const mealOf = async (id: string) => (await db.meals.get(id))!;

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('log mealFixes', () => {
  it('does nothing without its field', async () => {
    const r = runner();
    await r.go({ notes: ['x'] });
    expect(r.kept).toEqual([]);
    expect(r.problems).toEqual([]);
  });

  it('grams alone rescales the numbers, as an estimate from Claude', async () => {
    const m = await eat('Dal rice', 'lunch', { grams: 200, kcal: 300, proteinG: 10, carbsG: 50, fatG: 6 });
    const r = runner();
    await r.go({ mealFixes: [{ name: 'dal', grams: 300 }] });
    expect(r.problems).toEqual([]);
    expect(r.kept).toEqual(['Dal rice: 300 g · 450 kcal · P 15 · C 75 · F 9']);
    const after = await mealOf(m.id);
    expect(after.nutrition).toEqual({ grams: 300, kcal: 450, proteinG: 15, carbsG: 75, fatG: 9 });
    expect(after.nutritionFrom).toBe('claude');
  });

  it('numbers replace the numbers they name and keep the others', async () => {
    const m = await eat('Paneer wrap', 'dinner', { grams: 250, kcal: 500, proteinG: 20, carbsG: 50, fatG: 20 });
    const r = runner();
    await r.go({ mealFixes: [{ name: 'Paneer wrap', kcal: 620, fatG: 28.44 }] });
    expect((await mealOf(m.id)).nutrition).toEqual({ grams: 250, kcal: 620, proteinG: 20, carbsG: 50, fatG: 28.4 });
    expect(r.kept).toEqual(['Paneer wrap: 250 g · 620 kcal · P 20 · C 50 · F 28.4']);
  });

  it('a count alone rescales the numbers and the pieces: "three, not two"', async () => {
    const m = await eat('Roti', 'dinner', { kcal: 240, proteinG: 8 }, { count: 2 });
    const r = runner();
    await r.go({ mealFixes: [{ name: 'Roti', count: 3 }] });
    const after = await mealOf(m.id);
    expect(after.count).toBe(3);
    expect(after.nutrition).toEqual({ kcal: 360, proteinG: 12 });
    expect(r.kept).toEqual(['3 × Roti: 360 kcal · P 12']);
    expect((await db.meals.where('date').equals(today).count())).toBe(1);
  });

  it('a count on a portion that had none changes the count and says the numbers stayed', async () => {
    const m = await eat('Banana', 'snack', { kcal: 100 });
    const r = runner();
    await r.go({ mealFixes: [{ name: 'Banana', count: 2 }] });
    expect(r.problems[0]).toMatch(/no count, so its numbers were not rescaled/);
    expect((await mealOf(m.id)).count).toBe(2);
    expect((await mealOf(m.id)).nutrition).toEqual({ kcal: 100 });
  });

  it('remove takes the portion out and wins over other fields', async () => {
    const m = await eat('Samosa', 'snack', { kcal: 260 });
    const r = runner();
    await r.go({ mealFixes: [{ name: 'samosa', remove: true, kcal: 1 }] });
    expect(r.kept).toEqual(['Removed Samosa']);
    expect(await db.meals.get(m.id)).toBeUndefined();
  });

  it('an unknown name is a problem that names what is logged, and nothing changes', async () => {
    await eat('Dal rice', 'lunch', { kcal: 300 });
    const r = runner();
    await r.go({ mealFixes: [{ name: 'Pizza', remove: true }] });
    expect(r.kept).toEqual([]);
    expect(r.problems).toEqual(['No portion called "Pizza" is logged today. Logged today: Dal rice.']);
    const r2 = runner();
    await db.meals.clear();
    await r2.go({ mealFixes: [{ name: 'Pizza', remove: true }] });
    expect(r2.problems[0]).toMatch(/Nothing is logged that day/);
  });

  it('two portions with the same name are asked about, never guessed; a slot settles it', async () => {
    const a = await eat('Dal rice', 'lunch', { kcal: 300 });
    const b = await eat('Dal rice', 'dinner', { kcal: 400 });
    const r = runner();
    await r.go({ mealFixes: [{ name: 'Dal rice', remove: true }] });
    expect(r.kept).toEqual([]);
    expect(r.problems).toEqual(['"Dal rice" could be Dal rice (lunch) or Dal rice (dinner) today. Ask which, then repeat the fix with that slot.']);
    expect(await db.meals.count()).toBe(2);
    await r.go({ mealFixes: [{ name: 'Dal rice', slot: 'dinner', remove: true }] });
    expect(r.kept).toEqual(['Removed Dal rice']);
    expect(await db.meals.get(a.id)).toBeDefined();
    expect(await db.meals.get(b.id)).toBeUndefined();
  });

  it('two different foods that both fit a word are asked about', async () => {
    await eat('Chicken bowl', 'lunch', { kcal: 500 });
    await eat('Chicken wrap', 'dinner', { kcal: 450 });
    const r = runner();
    await r.go({ mealFixes: [{ name: 'chicken', kcal: 400 }] });
    expect(r.problems[0]).toMatch(/could be Chicken bowl \(lunch\) or Chicken wrap \(dinner\)/);
  });

  it("his own numbers are never overwritten, though a remove is allowed", async () => {
    const m = await eat('Oats', 'breakfast', { kcal: 350, proteinG: 12 }, { from: 'you' });
    const r = runner();
    await r.go({ mealFixes: [{ name: 'Oats', kcal: 500 }, { name: 'Oats', grams: 100 }] });
    expect(r.problems).toHaveLength(2);
    expect(r.problems[0]).toMatch(/he typed those numbers himself/);
    expect(await mealOf(m.id)).toMatchObject({ nutrition: { kcal: 350, proteinG: 12 }, nutritionFrom: 'you' });
    await r.go({ mealFixes: [{ name: 'Oats', remove: true }] });
    expect(r.kept).toEqual(['Removed Oats']);
  });

  it('bad numbers are problems and leave the rest; an empty fix is a problem; a missing name is skipped', async () => {
    const m = await eat('Dal rice', 'lunch', { grams: 200, kcal: 300 });
    const r = runner();
    await r.go({ mealFixes: [{ name: 'Dal rice', kcal: 'lots', proteinG: 20 }, { name: 'Dal rice' }, { kcal: 5 }, 'x'] });
    expect(r.problems).toEqual([
      'kcal for Dal rice has to be a number from 0 to 6000; lots was not used.',
      'Dal rice: a fix needs remove true, a count, grams or numbers; nothing changed.',
      'Each mealFixes item needs the name of the food; one was skipped.',
    ]);
    expect((await mealOf(m.id)).nutrition).toEqual({ grams: 200, kcal: 300, proteinG: 20 });
    const r2 = runner();
    await r2.go({ mealFixes: 'nope' });
    expect(r2.problems).toEqual(['mealFixes is a list of items, each with the food name; nothing changed.']);
  });

  it('a past day is fixed with date, never a day ahead', async () => {
    const y = addDays(today, -1);
    const m = await eat('Dal rice', 'lunch', { grams: 100, kcal: 150 }, { date: y });
    const r = runner();
    await r.go({ mealFixes: [{ name: 'Dal rice', date: 'yesterday', kcal: 200 }, { name: 'Dal rice', date: 'tomorrow', kcal: 1 }, { name: 'Dal rice', kcal: 1 }] });
    expect((await mealOf(m.id)).nutrition?.kcal).toBe(200);
    expect(r.kept).toEqual(['Dal rice (Wed 25 Nov): 100 g · 200 kcal']);
    expect(r.problems).toHaveLength(2);
    expect(r.problems[0]).toMatch(/date for Dal rice/);
    expect(r.problems[1]).toMatch(/No portion called "Dal rice" is logged today/);
  });

  it('caps the fixes in one call', async () => {
    await eat('Dal rice', 'lunch', { kcal: 300 });
    const r = runner();
    await r.go({ mealFixes: Array.from({ length: 14 }, () => ({ name: 'Dal rice', kcal: 310 })) });
    expect(r.problems).toEqual(['Only 12 fixes a call; the last 2 were skipped.']);
  });
});

describe('look food', () => {
  beforeEach(async () => {
    await profileRepo.updateSettings({ targets: { kcal: 2000, proteinG: 120 } });
    await eat('Oats, banana', 'breakfast', { grams: 250, kcal: 380, proteinG: 12, carbsG: 60, fatG: 8 });
    await eat('Dal rice', 'lunch', { grams: 300, kcal: 450, proteinG: 15, carbsG: 75, fatG: 9 }, { count: 2 });
    await eat('Mystery', 'snack');
  });

  it('one day: portions in slot order with numbers, totals, targets and what is left', async () => {
    const text = await look({ date: 'today' });
    expect(text).toBe(
      [
        'Food Thu 26 Nov (today): 3 portions, in the order eaten.',
        '- Breakfast: Oats, banana, 250 g · 380 kcal · P 12 · C 60 · F 8 (estimate)',
        '- Lunch: 2 × Dal rice, 300 g · 450 kcal · P 15 · C 75 · F 9 (estimate)',
        '- Snacks: Mystery (no calories yet)',
        'Total: 830 kcal · P 27 · C 135 · F 17 (1 without calories, so the total runs low).',
        'Targets: 2,000 kcal, 120 protein g. 1,170 kcal left, 93 g protein left.',
      ].join('\n'),
    );
  });

  it('defaults to today, says nothing logged for an empty day, and refuses a day ahead', async () => {
    expect(await look({ what: 'food' })).toMatch(/^Food Thu 26 Nov \(today\): 3 portions/);
    expect(await look({ date: 'yesterday' })).toBe('Food Wed 25 Nov: nothing logged. Targets: 2,000 kcal, 120 protein g.');
    await expect(look({ date: 'tomorrow' })).rejects.toThrow(/day ahead/);
    await expect(look({ date: 'soon' })).rejects.toThrow(/date is/);
  });

  it('a range gives per-day totals and the average over logged days', async () => {
    await eat('Pasta', 'dinner', { kcal: 700, proteinG: 25 }, { date: addDays(today, -2) });
    const text = await look({ from: addDays(today, -2), to: 'today' });
    expect(text).toContain('- Tue 24 Nov: 700 kcal, P 25 (1 portion)');
    expect(text).toContain('- Wed 25 Nov: nothing logged');
    expect(text).toContain('- Thu 26 Nov: 830 kcal, P 27 (3 portions)');
    expect(text).toContain('Average over 2 logged days: 765 kcal, P 26. Targets: 2,000 kcal, 120 protein g.');
    await expect(look({ from: addDays(today, -40), to: 'today' })).rejects.toThrow(/at most 31/);
    await expect(look({ from: 'today', to: 'yesterday' })).rejects.toThrow(/before/);
  });

  it('a query lists saved foods with their usual portion, and says when none match', async () => {
    const dal = (await foodRepo.list()).find((f) => f.name === 'Dal rice')!;
    await foodRepo.setNutrition(dal.id, { grams: 300, kcal: 450, proteinG: 15 }, 'you');
    expect(await look({ query: 'dal' })).toBe('Saved foods matching "dal" (1 of 1), with the usual portion:\n- Dal rice: 300 g · 450 kcal · P 15 (his numbers)');
    expect(await look({ query: 'pizza' })).toMatch(/No saved food matches "pizza"/);
  });
});

describe('context and the space', () => {
  it('is undefined when nothing was ever logged and no target is set', async () => {
    expect(await context()).toBeUndefined();
  });

  it('with a target and nothing eaten it names the targets', async () => {
    await profileRepo.updateSettings({ targets: { kcal: 2000, proteinG: 120 } });
    expect(await context()).toBe('## Food today\nNothing logged yet today.\nTargets: 2,000 kcal, 120 protein g.');
  });

  it('with food and no targets it gives the totals and the average, within its budget', async () => {
    await eat('Oats', 'breakfast', { kcal: 350, proteinG: 12 });
    await eat('Oats', 'breakfast', { kcal: 300, proteinG: 10 }, { date: addDays(today, -1) });
    const text = (await context())!;
    expect(text).toBe(
      ['## Food today', 'Eaten: 350 kcal · P 12 in 1 portion.', 'No targets set: propose some only if he asks what to aim for.', 'Last 7 days, average of 2 logged: 325 kcal, P 11.'].join('\n'),
    );
    expect(text.length).toBeLessThanOrEqual(900);
  });

  it('with food and targets it says what is left', async () => {
    await profileRepo.updateSettings({ targets: { kcal: 2000, proteinG: 120 } });
    await eat('Oats', 'breakfast', { kcal: 350, proteinG: 12 });
    expect(await context()).toContain('Targets: 2,000 kcal, 120 protein g. 1,650 kcal left, 108 g protein left.');
  });

  it('the space names the day on screen only when it is not today', async () => {
    const note = foodPart.space!.note!;
    const at = { date: today, now: new Date() };
    expect(await note('/food', at)).toBeUndefined();
    expect(await note(`/food/${today}`, at)).toBeUndefined();
    expect(await note('/food/2026-11-24', at)).toBe('The screen shows Tue 24 Nov, not today. Fix its portions with mealFixes and date 2026-11-24; new food still logs to today.');
  });

  it('stays inside its budgets', () => {
    expect(foodPart.rules!.body.length).toBeLessThanOrEqual(600);
    expect(foodPart.toolNotes!.length).toBeLessThanOrEqual(500);
    expect(foodPart.space!.rules.length).toBeLessThanOrEqual(900);
    expect(JSON.stringify(foodPart.fields).length).toBeLessThanOrEqual(450);
  });
});
