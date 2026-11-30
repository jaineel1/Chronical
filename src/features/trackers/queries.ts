/** Live reads for the trackers screens. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { useProfile } from '@/data/hooks';
import { trackerRepo } from '@/data/trackerRepo';
import { todayKey } from '@/lib/dates';
import { loadSummaries, summarize, type TrackerSummary } from './lib/load';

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

/** Every active tracker (or every archived one), most recently updated first. */
export function useTrackerSummaries(today: string, opts: { archived?: boolean; recentOnly?: boolean } = {}): TrackerSummary[] | undefined {
  return useLiveQuery(() => loadSummaries(today, opts), [today, opts.archived, opts.recentOnly]);
}

/** One tracker with all its readings; null when there is no such tracker. */
export function useTrackerSummary(id: string | undefined, today: string): TrackerSummary | null | undefined {
  return useLiveQuery(async () => {
    const t = id ? await trackerRepo.get(id) : undefined;
    if (!t) return null;
    return summarize(t, await trackerRepo.readings(t, { to: today }), today);
  }, [id, today]);
}
