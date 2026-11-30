/** Live reads for the notebook screens. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { useProfile } from '@/data/hooks';
import { byWritten, pageRepo } from '@/data/pageRepo';
import type { Page } from '@/data/types';
import { todayKey } from '@/lib/dates';

/** Today's game day and the rollover hour, moving on at the rollover while the screen is open. */
export function useToday(): { today: string; rollover?: number } {
  const profile = useProfile();
  const rollover = profile?.settings.rolloverHour;
  const [today, setToday] = useState(() => todayKey(rollover));
  useEffect(() => {
    setToday(todayKey(rollover));
    const t = setInterval(() => setToday(todayKey(rollover)), 60_000);
    return () => clearInterval(t);
  }, [rollover]);
  return { today, rollover };
}

/** Pages in shelf order (pinned first, then the latest written); put-away pages with `archived`. */
export function usePages(archived = false): Page[] | undefined {
  return useLiveQuery(() => pageRepo.list({ archived }), [archived]);
}

/** Pages most recently written first, pinned or not. */
export function useLatestPages(): Page[] | undefined {
  return useLiveQuery(async () => (await pageRepo.list()).sort(byWritten), []);
}

/** One page; null when there is no such page. */
export function usePage(id: string | undefined): Page | null | undefined {
  return useLiveQuery(async () => (id ? ((await pageRepo.get(id)) ?? null) : null), [id]);
}
