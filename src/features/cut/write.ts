/** Reading and setting the cut's target (`settings.cut`). The screen and `log.cutTarget` both write through here. */
import { db } from '@/data/db';
import { profileRepo } from '@/data/repo';
import type { Settings } from '@/data/types';
import { addDays } from '@/lib/dates';
import { TREND_DAYS, type CutTarget, type Weigh } from './cut';

export const KG_MIN = 20;
export const KG_MAX = 300;

/** Weights from day logs, enough for the trend and the two weekly averages. */
export async function readWeights(today: string, days = Math.max(TREND_DAYS, 14)): Promise<Weigh[]> {
  const logs = await db.dayLogs.where('date').between(addDays(today, -(days - 1)), today, true, true).toArray();
  return logs.filter((l) => typeof l.weightKg === 'number').map((l) => ({ date: l.date, kg: l.weightKg as number }));
}

export async function readTarget(): Promise<CutTarget | undefined> {
  return (await profileRepo.get())?.settings.cut;
}

/** Valid day key, or undefined. */
function isDay(s: string | undefined): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00`);
  return !Number.isNaN(d.getTime()) && d.getDate() === Number(s.slice(8));
}

/**
 * Check a change to the target against today: kg in range, the target date after today, the start date
 * not after today. Returns the problem in a sentence, or undefined when it is fine.
 */
export function targetProblem(t: CutTarget, today: string): string | undefined {
  for (const [k, v] of [['targetKg', t.targetKg], ['startKg', t.startKg]] as const) {
    if (v !== undefined && !(Number.isFinite(v) && v >= KG_MIN && v <= KG_MAX)) return `${k === 'targetKg' ? 'The target' : 'The start weight'} is a number of kg from ${KG_MIN} to ${KG_MAX}.`;
  }
  if (t.byDate !== undefined && !(isDay(t.byDate) && t.byDate > today)) return 'The target date is a day after today.';
  if (t.startDate !== undefined && !(isDay(t.startDate) && t.startDate <= today)) return 'The start date is today or a day before.';
  return undefined;
}

/**
 * Merge a change into the stored target. A new target with no start takes this week's newest weight
 * and its day as the start, so a pace since then can be shown. `clear` removes the target.
 */
export async function setTarget(change: CutTarget | 'clear', today: string): Promise<CutTarget | undefined> {
  if (change === 'clear') {
    await profileRepo.updateSettingsWith(() => ({ cut: undefined }) as Partial<Settings>);
    return undefined;
  }
  const latest = (await readWeights(today, 7)).sort((a, b) => b.date.localeCompare(a.date))[0];
  let next: CutTarget | undefined;
  await profileRepo.updateSettingsWith((cur) => {
    const merged: CutTarget = { ...cur.cut };
    for (const k of ['targetKg', 'byDate', 'startKg', 'startDate'] as const) if (change[k] !== undefined) (merged as Record<string, unknown>)[k] = change[k];
    if (merged.targetKg !== undefined && merged.startKg === undefined && latest) {
      merged.startKg = latest.kg;
      merged.startDate = merged.startDate ?? latest.date;
    }
    next = merged;
    return { cut: merged };
  });
  return next;
}
