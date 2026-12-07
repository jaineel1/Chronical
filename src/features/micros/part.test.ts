import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/data/db';
import { foodRepo, mealRepo, profileRepo, resetAll } from '@/data/repo';
import { supplementRepo } from '@/data/supplementRepo';
import { setSupplement } from '@/features/coach/read';
import { PARTS, runParts } from '@/features/console/parts';
import { todayKey } from '@/lib/dates';
import { microRows } from '@/lib/intake/micros';
import { microsPart } from './part';
import { readMicroDay } from './read';

// Supplements count from the day their row was made, so the tests run on the real today.
const TODAY = todayKey(4);
const at = { date: TODAY, now: new Date() };
const plan = (input: Record<string, unknown>) => runParts('plan', input, at, [microsPart]);
const look = (input: Record<string, unknown> = {}) => microsPart.looks!.micros!({ what: 'micros', ...input }, at);

async function eat(name: string, micros: Record<string, number> | undefined, kcal = 300) {
  const made = await foodRepo.ensure(name);
  await foodRepo.setNutrition(made.id, { kcal, ...(micros ? { micros } : {}) }, 'claude');
  await mealRepo.addPortion(TODAY, (await db.foods.get(made.id))!, 'lunch', {});
}

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('microsPart', () => {
  it('is registered, and does nothing when its fields are not given', async () => {
    expect(PARTS).toContain(microsPart);
    expect(await plan({ blocks: [] })).toEqual({ kept: [], problems: [] });
    expect(await microsPart.context!(at)).toBeUndefined();
  });

  it('adds a supplement with what a dose holds, updates it by name, and archives it', async () => {
    const r = await plan({ supplements: [{ name: 'Vitamin D3', slot: 'morning', dose: '1 capsule', micros: { vitd_iu: 1000 } }, { name: 'Magnesium glycinate', slot: 'night', micros: { magnesium_mg: 200 } }] });
    expect(r.problems).toEqual([]);
    expect(r.kept.map((k) => k.text)).toEqual(['Supplement added: Vitamin D3 (1 capsule, morning): Vitamin D 25 mcg', 'Supplement added: Magnesium glycinate (night): Magnesium 200 mg']);
    const again = await plan({ supplements: [{ name: 'vitamin d3', micros: { vitd_mcg: 50 }, slot: 'both' }] });
    expect(again.kept[0]?.text).toBe('Supplement updated: Vitamin D3 (1 capsule, morning and night): Vitamin D 50 mcg');
    expect(await supplementRepo.listActive()).toHaveLength(2);
    const gone = await plan({ supplements: [{ name: 'Magnesium glycinate', remove: true }] });
    expect(gone.kept[0]?.text).toMatch(/^Supplement removed: Magnesium glycinate/);
    expect((await supplementRepo.listActive()).map((s) => s.name)).toEqual(['Vitamin D3']);
    expect(await supplementRepo.all()).toHaveLength(2);
  });

  it('asks for what is missing instead of guessing', async () => {
    const r = await plan({ supplements: [{ name: 'Fish oil' }, { slot: 'night' }, { name: 'Zinc', slot: 'noon', micros: { zinc_mg: 900 } }, { name: 'Nothing', remove: true }] });
    expect(await supplementRepo.all()).toEqual([]);
    expect(r.problems.join('\n')).toMatch(/Fish oil was not added: say whether/);
    expect(r.problems.join('\n')).toMatch(/needs the name on the pack/);
    expect(r.problems.join('\n')).toMatch(/slot for Zinc is morning, night or both/);
    expect(r.problems.join('\n')).toMatch(/zinc_mg has to be a number from 0 to 200/);
    expect(r.problems.join('\n')).toMatch(/no supplement called "Nothing"/);
    const bare = await plan({ supplements: [{ name: 'Fish oil', slot: 'night' }] });
    expect(bare.kept[0]?.text).toBe('Supplement added: Fish oil (night). No amounts yet: ask for the label');
  });

  it('counts a supplement only on a day its check is ticked, and twice for both', async () => {
    await plan({ supplements: [{ name: 'Vitamin D3', slot: 'morning', micros: { vitd_mcg: 25 } }, { name: 'Zinc', slot: 'both', micros: { zinc_mg: 25 } }] });
    await eat('Paneer bhurji', { calcium: 480, zinc: 3 });
    await eat('Black coffee', undefined, 5);
    let day = await readMicroDay(TODAY);
    expect(day.supp).toEqual({});
    expect(day.food).toEqual({ calcium: 480, zinc: 3 });
    expect([day.portions, day.withMicros]).toEqual([2, 1]);
    await setSupplement(TODAY, 'am', true);
    day = await readMicroDay(TODAY);
    expect(day.supp).toEqual({ vitd: 25, zinc: 25 });
    await setSupplement(TODAY, 'pm', true);
    day = await readMicroDay(TODAY);
    expect(day.supp).toEqual({ vitd: 25, zinc: 50 });
    // 53 mg of zinc in all is past the limit of 40.
    expect(microRows(day.food, day.supp, day.own).find((r) => r.spec.id === 'zinc')).toMatchObject({ total: 53, over: true });
    const text = await look();
    expect(text).toMatch(/Zinc: 53 mg \(food 3, supplements 50\), 482% of the daily value 11 mg ABOVE THE UPPER LIMIT/);
    expect(text).toMatch(/1 of 2 portions carry no amounts/);
    expect(text).toMatch(/morning yes, night yes/);
    const ctx = (await microsPart.context!(at))!;
    expect(ctx).toMatch(/^## Micronutrients today/);
    expect(ctx).toMatch(/Above the upper limit: Zinc: 53 mg in total, above the upper limit of 40 mg a day\./);
    expect(ctx.length).toBeLessThan(1200);
    // The day before the supplements were on file holds none of them.
    expect((await readMicroDay('2020-01-01')).stack).toEqual([]);
  });

  it('fills in older meals: the saved meal and every portion of it, scaled, without touching what is there', async () => {
    // Dal rice: saved with his own macros, eaten three times in three sizes, no micros anywhere.
    const dal = await foodRepo.ensure('Dal rice');
    await foodRepo.setNutrition(dal.id, { grams: 400, kcal: 520, proteinG: 18 }, 'you');
    const saved = (await db.foods.get(dal.id))!;
    await mealRepo.addPortion('2026-11-20', saved, 'lunch', {});
    await mealRepo.addPortion('2026-11-21', saved, 'lunch', { grams: 200 });
    await mealRepo.addPortion(TODAY, saved, 'dinner', { grams: 600 });
    // Banana: never had any number; one portion with a count, one with a weight.
    const banana = await foodRepo.ensure('Banana');
    await mealRepo.addPortion('2026-11-22', banana, 'snack', {});
    await mealRepo.addPortion('2026-11-23', banana, 'snack', { grams: 240 });
    // Curd already has everything.
    await eat('Curd', { calcium: 200 });

    const missing = await look({ query: 'missing' });
    expect(missing).toMatch(/^2 saved meals lack numbers/);
    expect(missing).toMatch(/- Dal rice \(400 g · 520 kcal · P 18; eaten 3 times\): micros/);
    expect(missing).toMatch(/- Banana \(size unknown; eaten 2 times\): calories and macros and micros/);
    expect(missing).not.toMatch(/Curd/);

    const r = await plan({
      foodNumbers: [
        { name: 'Dal rice', kcal: 999, micros: { iron_mg: 4, fiber_g: 8 } },
        { name: 'Banana', grams: 120, kcal: 105, protein: 1.3, carbs: 27, fat: 0.4, micros: { potassium_mg: 420 } },
        { name: 'Curd', micros: { calcium_mg: 999 } },
        { name: 'Unknown thing', kcal: 100 },
      ],
    });
    expect(r.kept.map((k) => k.text)).toEqual(['Older meals filled in: 2 saved meals, 5 portions (Dal rice, Banana)']);
    expect(r.problems.join('\n')).toMatch(/Curd: nothing was missing/);
    expect(r.problems.join('\n')).toMatch(/No saved meal is called "Unknown thing"/);

    // His own macros stayed; micros came beside them, scaled per portion.
    expect((await db.foods.get(dal.id))?.nutrition).toEqual({ grams: 400, kcal: 520, proteinG: 18, micros: { iron: 4, fiber: 8 } });
    expect((await db.foods.get(dal.id))?.nutritionFrom).toBe('you');
    const dals = (await db.meals.where('foodId').equals(dal.id).sortBy('date')).map((m) => [m.nutrition?.kcal, m.nutrition?.micros, m.nutritionFrom]);
    expect(dals).toEqual([
      [520, { iron: 4, fiber: 8 }, 'you'],
      [260, { iron: 2, fiber: 4 }, 'you'],
      [780, { iron: 6, fiber: 12 }, 'you'],
    ]);
    // Banana got its numbers, and both portions theirs.
    expect((await db.foods.get(banana.id))?.nutrition).toEqual({ grams: 120, kcal: 105, proteinG: 1.3, carbsG: 27, fatG: 0.4, micros: { potassium: 420 } });
    const bananas = (await db.meals.where('foodId').equals(banana.id).sortBy('date')).map((m) => m.nutrition);
    expect(bananas[0]).toEqual({ grams: 120, kcal: 105, proteinG: 1.3, carbsG: 27, fatG: 0.4, micros: { potassium: 420 } });
    expect(bananas[1]).toEqual({ grams: 240, kcal: 210, proteinG: 2.6, carbsG: 54, fatG: 0.8, micros: { potassium: 840 } });
    expect((await db.foods.get((await db.foods.where('name').equals('Curd').first())!.id))?.nutrition?.micros).toEqual({ calcium: 200 });

    expect(await look({ query: 'missing' })).toMatch(/Nothing is left to fill in/);
    // A second pass changes nothing.
    expect((await plan({ foodNumbers: [{ name: 'Dal rice', micros: { iron_mg: 40 } }] })).kept).toEqual([]);
  });

  it('keeps a target of his own and compares against it', async () => {
    const r = await plan({ microTargets: { iron_mg: 8 } });
    expect(r.kept[0]?.text).toBe('His own daily target: Iron 8 mg');
    await plan({ microTargets: { vitd_mcg: 15 } });
    expect((await profileRepo.get())?.settings.microTargets).toEqual({ iron: 8, vitd: 15 });
    await eat('Dal', { iron: 4 });
    expect(await look()).toMatch(/Iron: 4 mg, 50% of his target 8 mg/);
    expect((await plan({ microTargets: { iron: 'much' } })).problems[0]).toMatch(/microTargets: iron_mg has to be a number/);
    await expect(look({ date: 'tomorrow' })).rejects.toThrow();
  });
});
