/** Live read for the micronutrient tiles. */
import { useLiveQuery } from 'dexie-react-hooks';
import { countMissing } from './backfill';
import { readMicroDay, type MicroDay } from './read';

/** The day's micronutrients and supplements, read again when a portion, a tick or a supplement changes. */
export function useMicroDay(date: string): MicroDay | undefined {
  return useLiveQuery(() => readMicroDay(date), [date]);
}

/** How many portions ever logged still lack calories or micros, and of how many saved meals. */
export function useMissingCount(): { portions: number; foods: number } | undefined {
  return useLiveQuery(() => countMissing(), []);
}
