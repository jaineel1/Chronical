/** The Brief screen's live read. */
import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useProfile } from '@/data/hooks';
import { useNow } from '@/features/campfire/parts';
import { DEFAULT_ROLLOVER_HOUR, todayKey } from '@/lib/dates';
import { gameMinute } from '@/lib/schedule/schedule';
import { buildBrief, type BriefSection } from './build';
import { readBriefData } from './read';

/** The briefing, live, kept current each minute. Undefined while it loads. */
export function useBrief(): { sections: BriefSection[]; today: string } | undefined {
  const profile = useProfile();
  const rollover = profile?.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const now = useNow(60_000);
  const today = todayKey(rollover, now);
  const data = useLiveQuery(() => readBriefData(today), [today]);
  const minute = gameMinute(now, rollover);
  return useMemo(() => (data ? { sections: buildBrief({ ...data, minute }), today } : undefined), [data, minute, today]);
}
