/**
 * Meal numbers: adding a day up, scaling a saved meal to a different portion, formatting, and
 * matching Claude's ## MEALS estimates to the meals the player logged. Pure.
 */
import type { MealSlot, Nutrition } from '@/data/types';
import { scaleMicros } from '@/lib/intake/micros';

export const MACROS = ['grams', 'kcal', 'proteinG', 'carbsG', 'fatG'] as const;

/** True when the portion has a calorie figure, the one number a day total needs. */
export function hasKcal(n: Nutrition | undefined): n is Nutrition & { kcal: number } {
  return typeof n?.kcal === 'number';
}

/** Sum of every known value. `counted` is how many portions had calories. */
export function sumNutrition(list: (Nutrition | undefined)[]): { total: Nutrition; counted: number } {
  const total: Nutrition = {};
  let counted = 0;
  for (const n of list) {
    if (!n) continue;
    if (hasKcal(n)) counted++;
    for (const k of MACROS) {
      const v = n[k];
      if (typeof v === 'number') total[k] = (total[k] ?? 0) + v;
    }
  }
  return { total, counted };
}

/** The saved portion scaled to `grams`. Without grams on either side the saved portion is used as is. */
export function scaleNutrition(saved: Nutrition, grams: number | undefined): Nutrition {
  if (grams === undefined || !saved.grams) return { ...saved };
  const f = grams / saved.grams;
  const out: Nutrition = { grams };
  for (const k of ['kcal', 'proteinG', 'carbsG', 'fatG'] as const) {
    const v = saved[k];
    if (typeof v === 'number') out[k] = Math.round(v * f * 10) / 10;
  }
  const micros = scaleMicros(saved.micros, f);
  if (micros) out.micros = micros;
  return out;
}

/**
 * A saved meal's numbers for a new portion of `grams` and/or `count` pieces. Grams win when both
 * sides have them; otherwise a count scales a saved portion that has a count. A count against a
 * saved portion of unknown size copies nothing (Claude estimates it), so 2 bananas never get the
 * numbers of one.
 */
export function scalePortion(saved: Nutrition | undefined, savedCount: number | undefined, portion: { grams?: number; count?: number }): Nutrition | undefined {
  const { grams, count } = portion;
  const gramsOnly = grams !== undefined ? { grams } : undefined;
  if (!saved) return gramsOnly;
  if (grams !== undefined && saved.grams) return scaleNutrition(saved, grams);
  if (count === undefined) return scaleNutrition(saved, grams);
  if (!savedCount) return gramsOnly;
  const f = count / savedCount;
  const out: Nutrition = {};
  for (const k of MACROS) {
    const v = saved[k];
    if (typeof v === 'number') out[k] = Math.round(v * f * 10) / 10;
  }
  const micros = scaleMicros(saved.micros, f);
  if (micros) out.micros = micros;
  if (grams !== undefined) out.grams = grams;
  return out;
}

/** "2 × Banana", or the name alone without a count. */
export function portionName(name: string, count: number | undefined): string {
  return count !== undefined ? `${count} × ${name}` : name;
}

function int(n: number): string {
  return Math.round(n).toLocaleString('en-IN');
}

/** "250 g · 380 kcal · P 12 · C 60 · F 8", only the parts that are known. */
export function formatNutrition(n: Nutrition | undefined, opts: { grams?: boolean } = {}): string {
  if (!n) return '';
  const parts: string[] = [];
  if (opts.grams !== false && typeof n.grams === 'number') parts.push(`${int(n.grams)} g`);
  if (typeof n.kcal === 'number') parts.push(`${int(n.kcal)} kcal`);
  if (typeof n.proteinG === 'number') parts.push(`P ${int(n.proteinG)}`);
  if (typeof n.carbsG === 'number') parts.push(`C ${int(n.carbsG)}`);
  if (typeof n.fatG === 'number') parts.push(`F ${int(n.fatG)}`);
  return parts.join(' · ');
}

export interface MealEstimate extends Nutrition {
  slot?: MealSlot;
  name: string;
}

export interface LoggedMeal {
  id: string;
  slot: MealSlot;
  name: string;
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/**
 * Pairs each estimate with one logged meal: same name and slot first, then same name, then a name
 * that contains the other. Each meal is used once; estimates that match nothing are returned apart.
 */
export function matchEstimates(meals: LoggedMeal[], estimates: MealEstimate[]): { pairs: { mealId: string; estimate: MealEstimate }[]; unmatched: MealEstimate[] } {
  const free = new Map(meals.map((m) => [m.id, m]));
  const pairs: { mealId: string; estimate: MealEstimate }[] = [];
  const unmatched: MealEstimate[] = [];
  const tests: ((m: LoggedMeal, e: MealEstimate) => boolean)[] = [
    (m, e) => norm(m.name) === norm(e.name) && (!e.slot || e.slot === m.slot),
    (m, e) => norm(m.name) === norm(e.name),
    (m, e) => {
      const a = norm(m.name);
      const b = norm(e.name);
      return !!a && !!b && (a.includes(b) || b.includes(a));
    },
  ];
  for (const e of estimates) {
    let hit: LoggedMeal | undefined;
    for (const test of tests) {
      hit = [...free.values()].find((m) => test(m, e));
      if (hit) break;
    }
    if (hit) {
      free.delete(hit.id);
      pairs.push({ mealId: hit.id, estimate: e });
    } else {
      unmatched.push(e);
    }
  }
  return { pairs, unmatched };
}

/** The numbers of an estimate, without its name and slot. */
export function nutritionOf(e: MealEstimate): Nutrition {
  const out: Nutrition = {};
  for (const k of MACROS) {
    const v = e[k];
    if (typeof v === 'number') out[k] = v;
  }
  return out;
}
