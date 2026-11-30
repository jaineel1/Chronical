/** Reads for coming up: the part's (plain async) and the screens' (live hooks). */
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/data/db';
import { datedRepo, isOpen } from '@/data/datedRepo';
import { useDayLog, useLatestBrief, useProfile } from '@/data/hooks';
import type { DatedItem } from '@/data/types';
import { letterQuests, promisesIn } from '@/lib/game/quests';
import { addDays, todayKey } from '@/lib/dates';
import { plainName } from '@/features/console/match';
import type { PromiseRow } from './horizon';

/** How far back an undone promise still counts as late (as on the promises tile). */
export const PROMISE_LATE_DAYS = 14;

/** Promises (`by: 'talk'` quests) on the day logs from `from` to `to`, inclusive. */
export async function readPromises(from: string, to: string): Promise<PromiseRow[]> {
  const logs = await db.dayLogs.where('date').between(from, to, true, true).toArray();
  return logs.flatMap((log) => promisesIn(log.quests ?? []).map((q) => ({ date: log.date, id: q.id, text: q.text, done: q.done })));
}

/** Whether the profile lets money into prompts. */
export async function moneyAllowed(): Promise<boolean> {
  const p = await db.profile.get('me');
  return !p?.settings?.excludeMoney;
}

/** The game day an ISO time falls on. */
function dayOfIso(iso: string, rollover: number): string {
  return todayKey(rollover, new Date(iso));
}

/** Open items, plus the ones ticked today (so a tick on the tile can be undone). */
export function useTileItems(date: string, rollover: number): DatedItem[] | undefined {
  return useLiveQuery(async () => {
    const rows = await datedRepo.list();
    return rows.filter((i) => isOpen(i) || (!!i.doneAt && !i.droppedAt && dayOfIso(i.doneAt, rollover) === date));
  }, [date, rollover]);
}

export interface TileQuest {
  date: string;
  id: string;
  text: string;
  done: boolean;
  label: 'promised' | 'quest';
  /** A promise from an earlier day that is still not kept. */
  late?: boolean;
}

/**
 * What is owed from the day logs: promises of the last two weeks that are still not kept (late),
 * today's promises (on today's log) and the letter's quests (on the log of the night before, when
 * that letter is the latest and came after any fresh start).
 */
export function useTodayQuests(date: string): TileQuest[] | undefined {
  const brief = useLatestBrief();
  const profile = useProfile();
  const today = useDayLog(date);
  const unkept = useLiveQuery(async () => (await readPromises(addDays(date, -PROMISE_LATE_DAYS), addDays(date, -1))).filter((p) => !p.done), [date]);
  if (brief === undefined || profile === undefined || today === undefined || unkept === undefined) return undefined;
  // A fresh start lets go of what was promised before it.
  const freshDay = profile?.freshStartAt ? profile.freshStartAt.slice(0, 10) : '';
  const late: TileQuest[] = unkept.filter((p) => p.date >= freshDay).map((p) => ({ ...p, label: 'promised', late: true }));
  const promises: TileQuest[] = promisesIn(today?.quests ?? []).map((q) => ({ date, id: q.id, text: q.text, done: q.done, label: 'promised' }));
  let quests: TileQuest[] = [];
  if (brief && addDays(brief.date, 1) === date) {
    const written = brief.repliedAt ?? brief.updatedAt;
    const beforeFresh = !!profile?.freshStartAt && written < profile.freshStartAt;
    if (!beforeFresh) quests = letterQuests(brief.quests ?? []).map((q) => ({ date: brief.date, id: q.id, text: q.text, done: q.done, label: 'quest' }));
  }
  return [...late, ...promises, ...quests];
}

/** Every item, for the screen. */
export function useAllDated(): DatedItem[] | undefined {
  return useLiveQuery(() => datedRepo.list(), []);
}

/** Open items with this person, soonest first (for their page). */
export function useDatedWith(name: string | undefined, max = 3): DatedItem[] | undefined {
  return useLiveQuery(async () => {
    if (!name) return [];
    const rows = await datedRepo.list({ open: true });
    return rows.filter((i) => !!i.person && samePerson(i.person, name)).slice(0, max);
  }, [name, max]);
}

/** "Rajan" and "Rajan Desai" are the same person: every word of the shorter name is a word of the longer. */
export function samePerson(a: string, b: string): boolean {
  const x = plainName(a).split(' ').filter(Boolean);
  const y = plainName(b).split(' ').filter(Boolean);
  if (!x.length || !y.length) return false;
  const [short, long] = x.length <= y.length ? [x, new Set(y)] : [y, new Set(x)];
  return short.every((w) => long.has(w));
}
