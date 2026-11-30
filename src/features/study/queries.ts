/** Live reads for the Study screens. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { useProfile } from '@/data/hooks';
import { studyRepo, type SubjectWithTopics } from '@/data/studyRepo';
import { todayKey } from '@/lib/dates';

/** Today's game day, moving on at the rollover while the screen is open. */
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

/** Running subjects with their topics, the nearest exam first. Undefined while loading. */
export function useSubjects(): SubjectWithTopics[] | undefined {
  return useLiveQuery(() => studyRepo.list(), []);
}

export function useArchivedSubjects(): SubjectWithTopics[] | undefined {
  return useLiveQuery(() => studyRepo.list({ archived: true }), []);
}

/** One subject with its topics; null when there is none by that id. */
export function useSubject(id: string | undefined): SubjectWithTopics | null | undefined {
  return useLiveQuery(async () => {
    const subject = id ? await studyRepo.getSubject(id) : undefined;
    if (!subject) return null;
    return { subject, topics: await studyRepo.topicsOf(subject.id) };
  }, [id]);
}
