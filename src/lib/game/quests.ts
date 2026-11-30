/**
 * The three kinds of quest that share `DayLog.quests`: the letter's (set by a nightly reply), the weekly and
 * monthly review's (id prefix, `isPeriodQuest`), and the promises the player made to the console
 * (`by: 'talk'`, kept on the day they are due). Older rows have no `by`; they are letter or period quests.
 */
import type { Quest } from '@/data/types';
import { isPeriodQuest } from '@/lib/parse/weekly';

/** A promise the player made to the console. */
export function isPromise(q: Pick<Quest, 'by'>): boolean {
  return q.by === 'talk';
}

/** The quests a nightly letter set: neither a weekly or monthly quest nor a promise. */
export function letterQuests<Q extends Pick<Quest, 'id' | 'by'>>(quests: readonly Q[]): Q[] {
  return quests.filter((q) => !isPeriodQuest(q) && !isPromise(q));
}

/** The promises in one day's quests. */
export function promisesIn<Q extends Pick<Quest, 'by'>>(quests: readonly Q[]): Q[] {
  return quests.filter(isPromise);
}

/** The promises due on one day: the `by: 'talk'` quests on that day's own log. */
export function promisesOn(log: { quests: readonly Quest[] } | null | undefined): Quest[] {
  return log ? promisesIn(log.quests) : [];
}
