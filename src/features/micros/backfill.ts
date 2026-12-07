/**
 * Older meals: saved meals and portions logged before micronutrients were followed (or with no calories
 * at all) get their numbers once Claude estimates them for the saved meal's usual portion. Nothing that
 * is already there is written over, and numbers he typed stay his.
 */
import { db } from '@/data/db';
import { foodRepo, mealRepo } from '@/data/repo';
import type { Food, Meal, Micros, Nutrition } from '@/data/types';
import { scaleMicros } from '@/lib/intake/micros';
import { scalePortion } from '@/lib/nutrition';

export interface MissingFood {
  food: Food;
  portions: number;
  /** Portions of it with no micros. */
  noMicros: number;
  /** Portions of it with no calories. */
  noKcal: number;
  needsMicros: boolean;
  needsNumbers: boolean;
}

const hasMicros = (n: Nutrition | undefined) => !!n?.micros && Object.keys(n.micros).length > 0;

/** Every saved meal that lacks micros or calories, itself or on a portion of it; the most eaten first. */
export async function readMissing(): Promise<MissingFood[]> {
  const [foods, meals] = await Promise.all([db.foods.toArray(), db.meals.toArray()]);
  const by = new Map<string, Meal[]>();
  for (const m of meals) by.set(m.foodId, [...(by.get(m.foodId) ?? []), m]);
  return foods
    .map((food) => {
      const mine = by.get(food.id) ?? [];
      const noMicros = mine.filter((m) => !hasMicros(m.nutrition)).length;
      const noKcal = mine.filter((m) => m.nutrition?.kcal === undefined).length;
      return { food, portions: mine.length, noMicros, noKcal, needsMicros: !hasMicros(food.nutrition) || noMicros > 0, needsNumbers: food.nutrition?.kcal === undefined || noKcal > 0 };
    })
    .filter((f) => f.portions > 0 && (f.needsMicros || f.needsNumbers))
    .sort((a, b) => b.portions - a.portions || a.food.name.localeCompare(b.food.name));
}

/** How many portions lack micros, for the tile. */
export async function countMissing(): Promise<{ portions: number; foods: number }> {
  const list = await readMissing();
  return { portions: list.reduce((n, f) => n + Math.max(f.noMicros, f.noKcal), 0), foods: list.length };
}

/** A portion's size against the saved meal's usual portion: by grams, else by calories, else by count, else the same. */
export function portionFactor(meal: Meal, food: Food): number {
  const n = meal.nutrition;
  const f = food.nutrition;
  if (n?.grams && f?.grams) return n.grams / f.grams;
  if (n?.kcal && f?.kcal) return n.kcal / f.kcal;
  if (meal.count && food.count) return meal.count / food.count;
  return 1;
}

export interface FillResult {
  food: Food;
  /** The saved meal got calories and macros it did not have. */
  numbers: boolean;
  /** The saved meal got micros it did not have. */
  micros: boolean;
  portionsNumbers: number;
  portionsMicros: number;
}

/**
 * Gives a saved meal the numbers of its usual portion where it has none, then every portion of it what
 * it lacks, scaled to that portion. `estimate` is for the usual portion: its `grams` is used only when
 * the saved meal has no weight.
 */
export async function fillFood(food: Food, estimate: Nutrition | undefined, micros: Micros | undefined): Promise<FillResult> {
  const out: FillResult = { food, numbers: false, micros: false, portionsNumbers: 0, portionsMicros: 0 };
  let saved: Nutrition | undefined = food.nutrition;
  if (estimate?.kcal !== undefined && saved?.kcal === undefined) {
    saved = { ...estimate, ...saved };
    if (!hasMicros(saved)) delete saved.micros;
    out.numbers = true;
  }
  if (micros && saved && !hasMicros(saved)) {
    saved = { ...saved, micros };
    out.micros = true;
  }
  if (!saved) return out;
  if (out.numbers || out.micros) await foodRepo.setNutrition(food.id, saved, food.nutritionFrom ?? 'claude');
  const now: Food = { ...food, nutrition: saved };
  for (const meal of await db.meals.where('foodId').equals(food.id).toArray()) {
    if (meal.nutrition?.kcal === undefined && saved.kcal !== undefined) {
      const n = scalePortion(saved, now.count, { grams: meal.nutrition?.grams, count: meal.count });
      if (n?.kcal === undefined) continue;
      await mealRepo.setNutrition(meal.id, n, 'claude');
      out.portionsNumbers++;
      if (hasMicros(n)) out.portionsMicros++;
    } else if (meal.nutrition && !hasMicros(meal.nutrition) && hasMicros(saved)) {
      const scaled = scaleMicros(saved.micros, portionFactor(meal, now));
      if (!scaled) continue;
      await mealRepo.setNutrition(meal.id, { ...meal.nutrition, micros: scaled }, meal.nutritionFrom ?? 'claude');
      out.portionsMicros++;
    }
  }
  return out;
}
