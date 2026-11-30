/** Live reads for the cards screens. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { cardRepo } from '@/data/cardRepo';
import { useProfile } from '@/data/hooks';
import type { Card } from '@/data/types';
import { todayKey } from '@/lib/dates';

/** Today's game day, moving on at the rollover hour while the screen is open. */
export function useCardsToday(): string {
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

/** Every card; undefined while loading. */
export function useCards(): Card[] | undefined {
  return useLiveQuery(() => cardRepo.list(), []);
}

/** Graded counts of the last 7 days. */
export function useReviewedWeek(today: string) {
  return useLiveQuery(() => cardRepo.reviewedSince(today, 7), [today]);
}
