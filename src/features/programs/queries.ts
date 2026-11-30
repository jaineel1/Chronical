/** Live reads for the program screens: the page and tracker names a goal can point at. */
import { useLiveQuery } from 'dexie-react-hooks';
import { pageRepo } from '@/data/pageRepo';
import { trackerRepo } from '@/data/trackerRepo';
import { BUILTINS } from '@/features/trackers/lib/load';

/** Titles of the notebook's pages, in shelf order. */
export function usePageTitles(): string[] | undefined {
  return useLiveQuery(async () => (await pageRepo.list()).map((p) => p.title), []);
}

/** Names of active trackers, then the day-log series that have no tracker row yet. */
export function useTrackerNames(): string[] | undefined {
  return useLiveQuery(async () => {
    const rows = await trackerRepo.list();
    const own = rows.map((t) => t.name);
    const sources = new Set(rows.map((t) => t.source).filter(Boolean));
    return [...own, ...BUILTINS.filter((b) => !sources.has(b.source)).map((b) => b.name)];
  }, []);
}
