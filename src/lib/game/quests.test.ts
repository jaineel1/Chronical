import { describe, expect, it } from 'vitest';
import type { Quest } from '@/data/types';
import { PERIOD_QUEST_PREFIX } from '@/lib/parse/weekly';
import { isPromise, letterQuests, promisesIn, promisesOn } from './quests';

const q = (id: string, by?: 'talk'): Quest => ({ id, text: id, done: false, ...(by ? { by } : {}) });

describe('quest kinds', () => {
  const all = [q('a'), q(`${PERIOD_QUEST_PREFIX.weekly}w`), q(`${PERIOD_QUEST_PREFIX.monthly}m`), q('p', 'talk')];
  it('tells the letter quests from period quests and promises; rows without the marker are not promises', () => {
    expect(letterQuests(all).map((x) => x.id)).toEqual(['a']);
    expect(promisesIn(all).map((x) => x.id)).toEqual(['p']);
    expect(isPromise(q('a'))).toBe(false);
  });
  it('reads promises off a day log, or none', () => {
    expect(promisesOn({ quests: all }).map((x) => x.id)).toEqual(['p']);
    expect(promisesOn(undefined)).toEqual([]);
    expect(promisesOn(null)).toEqual([]);
  });
});
