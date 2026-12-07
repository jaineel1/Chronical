/** Live read for the micronutrient tiles. */
import { useLiveQuery } from 'dexie-react-hooks';
import { readMicroDay, type MicroDay } from './read';

/** The day's micronutrients and supplements, read again when a portion, a tick or a supplement changes. */
export function useMicroDay(date: string): MicroDay | undefined {
  return useLiveQuery(() => readMicroDay(date), [date]);
}
