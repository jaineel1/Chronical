/** Live reads for the Apple Health screen. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { useProfile } from '@/data/hooks';
import { addDays, todayKey } from '@/lib/dates';
import { healthDays, type HealthDay } from './apply';

/** Days the screen lists. */
export const HEALTH_SCREEN_DAYS = 7;

/** Today's game day, moving on at the rollover while the screen is open. */
export function useHealthToday(): string {
  const rollover = useProfile()?.settings.rolloverHour;
  const [today, setToday] = useState(() => todayKey(rollover));
  useEffect(() => {
    setToday(todayKey(rollover));
    const t = setInterval(() => setToday(todayKey(rollover)), 60_000);
    return () => clearInterval(t);
  }, [rollover]);
  return today;
}

/** The last 7 days that have any Health number (or one of his own in its place), newest first. */
export function useHealthDays(today: string): HealthDay[] | undefined {
  return useLiveQuery(() => healthDays(addDays(today, -(HEALTH_SCREEN_DAYS - 1)), today), [today]);
}
