/** Live reads for the food screens: the day's portions with their food names, saved foods, a week. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db } from '@/data/db';
import { useProfile } from '@/data/hooks';
import type { Food, Meal } from '@/data/types';
import { addDays, todayKey } from '@/lib/dates';
import type { Targets } from './lib/day';

export interface Portion {
  meal: Meal;
  name: string;
}

/** Today's game day, moving on at the rollover hour while the screen is open. */
export function useToday(): string {
  const profile = useProfile();
  const rollover = profile?.settings.rolloverHour;
  const [today, setToday] = useState(() => todayKey(rollover));
  useEffect(() => {
    setToday(todayKey(rollover));
    const t = setInterval(() => setToday(todayKey(rollover)), 60_000);
    return () => clearInterval(t);
  }, [rollover]);
  return today;
}

/** The targets he set (any may be missing); undefined until the profile has loaded. */
export function useTargets(): Targets | undefined {
  return useProfile()?.settings.targets;
}

/** The day's portions in the order eaten, each with its food's name. */
export function usePortions(date: string): Portion[] | undefined {
  return useLiveQuery(async () => {
    const meals = await db.meals.where('date').equals(date).sortBy('createdAt');
    const foods = await db.foods.bulkGet(meals.map((m) => m.foodId));
    return meals.map((meal, i) => ({ meal, name: foods[i]?.name ?? 'Something' }));
  }, [date]);
}

/** His saved foods. */
export function useFoods(): Food[] | undefined {
  return useLiveQuery(() => db.foods.orderBy('name').toArray(), []);
}

/** Every portion of the 7 days ending at `end`. */
export function useWeekMeals(end: string): Meal[] | undefined {
  return useLiveQuery(() => db.meals.where('date').between(addDays(end, -6), end, true, true).toArray(), [end]);
}
