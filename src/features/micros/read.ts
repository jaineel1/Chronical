/** One day of micronutrients: what the logged food holds, what the supplements taken add. Reads only. */
import { db } from '@/data/db';
import { profileRepo } from '@/data/repo';
import { supplementRepo } from '@/data/supplementRepo';
import type { Micros, Supplement } from '@/data/types';
import { readFacts } from '@/features/coach/read';
import { DEFAULT_ROLLOVER_HOUR, todayKey } from '@/lib/dates';
import { sumMicros } from '@/lib/intake/micros';

export const SLOT_WORDS: Record<Supplement['slot'], string> = { am: 'morning', pm: 'night', both: 'morning and night' };

export interface StackItem {
  supplement: Supplement;
  /** How many times its dose counts on the day: 0 when its check is not ticked, 2 for "both" with both ticked. */
  times: number;
}

export interface MicroDay {
  date: string;
  food: Micros;
  supp: Micros;
  /** The supplements that were his on that day, by name. */
  stack: StackItem[];
  own?: Micros;
  portions: number;
  /** Portions that carry micros. Fewer than `portions` means the food side runs low. */
  withMicros: number;
  taken: { am: boolean; pm: boolean };
}

/** Was this supplement his on `date`: made on or before it, and not archived on or before it. */
export function activeOn(s: Supplement, date: string, rollover: number): boolean {
  if (todayKey(rollover, new Date(s.createdAt)) > date) return false;
  return !s.archivedAt || todayKey(rollover, new Date(s.archivedAt)) > date;
}

export function timesTaken(slot: Supplement['slot'], taken: { am: boolean; pm: boolean }): number {
  if (slot === 'both') return Number(taken.am) + Number(taken.pm);
  return slot === 'am' ? Number(taken.am) : Number(taken.pm);
}

export async function readMicroDay(date: string): Promise<MicroDay> {
  const [meals, all, facts, profile] = await Promise.all([db.meals.where('date').equals(date).toArray(), supplementRepo.all(), readFacts(date), profileRepo.get()]);
  const rollover = profile?.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const taken = { am: facts.ticked?.suppAm === true || facts.routines?.am === true, pm: facts.ticked?.suppPm === true || facts.routines?.pm === true };
  const stack = all.filter((s) => activeOn(s, date, rollover)).map((supplement) => ({ supplement, times: timesTaken(supplement.slot, taken) }));
  const doses: (Micros | undefined)[] = [];
  for (const item of stack) for (let i = 0; i < item.times; i++) doses.push(item.supplement.micros);
  return {
    date,
    food: sumMicros(meals.map((m) => m.nutrition?.micros)),
    supp: sumMicros(doses),
    stack,
    own: profile?.settings.microTargets,
    portions: meals.length,
    withMicros: meals.filter((m) => m.nutrition?.micros && Object.keys(m.nutrition.micros).length > 0).length,
    taken,
  };
}
