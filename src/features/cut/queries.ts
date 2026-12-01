/** Live reads for the Cut screen. */
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/data/db';
import type { Photo } from '@/data/types';
import type { CutTarget, Weigh } from './cut';
import { readTarget, readWeights } from './write';

export interface CutData {
  weights: Weigh[];
  target?: CutTarget;
  /** The newest progress photo and the one before it to set beside it (see `photoPair`). */
  photos: Photo[];
}

/**
 * The two photos to set side by side: the newest, and the newest of the same angle from an earlier day;
 * failing that, the newest from any earlier day. One or none when there are not two days of photos.
 */
export function photoPair(photos: readonly Photo[]): Photo[] {
  const sorted = [...photos].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const newest = sorted[0];
  if (!newest) return [];
  const earlier = sorted.filter((p) => p.date < newest.date);
  const before = earlier.find((p) => p.angle === newest.angle) ?? earlier[0];
  return before ? [before, newest] : [newest];
}

export function useCut(today: string): CutData | undefined {
  return useLiveQuery(async () => {
    const [weights, target, photos] = await Promise.all([readWeights(today), readTarget(), db.photos.toArray()]);
    return { weights, target, photos: photoPair(photos) };
  }, [today]);
}
