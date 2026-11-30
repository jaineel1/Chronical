/**
 * Trackers as the part and the screens read them: the built-in day-log series, finding a tracker by
 * a spoken name, and one summary per tracker (last, trend, pace, best). Reads through trackerRepo.
 */
import { trackerRepo, type TrackerSource } from '@/data/trackerRepo';
import type { AreaId, Tracker } from '@/data/types';
import { matchName, plainName, type Match } from '@/features/console/match';
import { addDays } from '@/lib/dates';
import { best, daily, pace, stalled, trend, type Day, type Pace, type Reading, type SeriesOpts, type Trend } from './series';

export interface Builtin {
  source: TrackerSource;
  name: string;
  unit: string;
  better?: 'up' | 'down';
  area: AreaId;
  /** Other names he may use for it. */
  aliases: string[];
}

/** The day's fixed numbers, which work as trackers too (target, pace) but are logged with `log.numbers`. */
export const BUILTINS: readonly Builtin[] = [
  { source: 'weightKg', name: 'Weight', unit: 'kg', area: 'body', aliases: ['body weight', 'bodyweight', 'weight kg'] },
  { source: 'sleepHours', name: 'Sleep', unit: 'h', better: 'up', area: 'body', aliases: ['sleep hours', 'hours slept'] },
  { source: 'steps', name: 'Steps', unit: 'steps', better: 'up', area: 'body', aliases: ['daily steps', 'step count'] },
  { source: 'screenMin', name: 'Screen time', unit: 'min', better: 'down', area: 'attention', aliases: ['screen', 'screen minutes', 'phone time'] },
  { source: 'waterL', name: 'Water', unit: 'L', better: 'up', area: 'body', aliases: ['water litres', 'water intake'] },
  { source: 'deepWorkHours', name: 'Deep work', unit: 'h', better: 'up', area: 'work', aliases: ['deep work hours', 'focus hours'] },
];

/**
 * The tracker a spoken name means: exact first, then a name whose words hold all of the other's.
 * A name that only shares a word or two ("10 km run" against "5 km run") is a new thing, not a match.
 */
export function findByName<T>(items: readonly T[], nameOf: (item: T) => string, wanted: string): Match<T> {
  const w = plainName(wanted).split(' ').filter(Boolean);
  if (!w.length) return { kind: 'none' };
  const ws = new Set(w);
  const close = items.filter((it) => {
    const own = plainName(nameOf(it)).split(' ').filter(Boolean);
    if (!own.length) return false;
    const os = new Set(own);
    return w.every((x) => os.has(x)) || own.every((x) => ws.has(x));
  });
  return close.length ? matchName(close, nameOf, wanted) : { kind: 'none' };
}

/**
 * The built-in series a name means: its name, its key or an alias, exactly. "Sleep quality" is a
 * tracker of its own, not Sleep.
 */
export function builtinFor(name: string): Builtin | undefined {
  const p = plainName(name);
  if (!p) return undefined;
  return BUILTINS.find((b) => [b.name, ...b.aliases].some((n) => plainName(n) === p) || b.source.toLowerCase() === name.trim().toLowerCase());
}

/** A built-in series seen as a tracker before a row exists for it (look reads it; nothing is written). */
export function virtualTracker(b: Builtin): Tracker {
  return { id: `source:${b.source}`, createdAt: '', updatedAt: '', name: b.name, unit: b.unit, better: b.better, area: b.area, source: b.source };
}

export function optsOf(t: Tracker): SeriesOpts {
  return { better: t.better, sum: t.sum, target: t.target, targetDate: t.targetDate, targetFrom: t.targetFrom };
}

export interface TrackerSummary {
  tracker: Tracker;
  readings: Reading[];
  days: Day[];
  last?: Reading;
  trend: Trend;
  pace: Pace;
  best?: Day;
  stalled: boolean;
  /** When it was last touched: the newest of its last reading and its settings, as an ISO-ish sort key. */
  touched: string;
}

export function summarize(tracker: Tracker, readings: Reading[], today: string): TrackerSummary {
  const opts = optsOf(tracker);
  const days = daily(readings, opts);
  const last = readings.reduce<Reading | undefined>((a, r) => (!a || r.date >= a.date ? r : a), undefined);
  const touched = [tracker.updatedAt, ...readings.map((r) => r.at ?? `${r.date}T12:00:00`)].sort().at(-1) ?? '';
  return { tracker, readings, days, last, trend: trend(days, today, opts), pace: pace(days, today, opts), best: best(days, opts), stalled: stalled(days, opts), touched };
}

/** Readings far enough back for the trend, the pace and a sparkline. */
export const RECENT_DAYS = 120;

/** Every active tracker summarised, most recently touched first. `recentOnly` reads only the last 120 days. */
export async function loadSummaries(today: string, opts: { archived?: boolean; recentOnly?: boolean } = {}): Promise<TrackerSummary[]> {
  const trackers = await trackerRepo.list({ archived: opts.archived });
  const range = opts.recentOnly ? { from: addDays(today, -RECENT_DAYS), to: today } : { to: today };
  const out = await Promise.all(
    trackers.map(async (t) => {
      let readings = await trackerRepo.readings(t, range);
      // A tracker read in a window still shows its last reading when that is older.
      if (opts.recentOnly && !readings.length && !t.source) readings = (await trackerRepo.readings(t, { to: today })).slice(-1);
      return summarize(t, readings, today);
    }),
  );
  return out.sort((a, b) => b.touched.localeCompare(a.touched) || a.tracker.name.localeCompare(b.tracker.name));
}
