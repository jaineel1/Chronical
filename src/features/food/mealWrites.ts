/** The writes the food screen needs that the shared repositories do not have. */
import { db } from '@/data/db';
import type { Meal } from '@/data/types';
import { nowIso } from '@/lib/dates';

/** Put back a portion that was just removed, with its own id, so its place in the day is kept. */
export async function restoreMeal(meal: Meal): Promise<void> {
  await db.meals.put({ ...meal, updatedAt: nowIso() });
}
