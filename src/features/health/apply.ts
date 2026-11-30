/**
 * Files an Apple Health line into the game with no model call. Steps, sleep, weight and workout minutes
 * go into that day's log; active energy, resting heart rate and distance become readings on trackers of
 * those names. A number he typed or said that day is never written over: only a number Health wrote
 * itself (marked by `DayLog.fromHealth`, or a tracker reading with the note "from Health") is replaced.
 * The same line twice changes nothing the second time.
 */
import { db } from '@/data/db';
import { dayLogRepo, profileRepo } from '@/data/repo';
import { trackerRepo } from '@/data/trackerRepo';
import type { DayLog } from '@/data/types';
import { todayKey } from '@/lib/dates';
import { HEALTH_KEYS, healthValueText, parseHealthLine, type HealthKey, type HealthLogField } from './line';

/** The note on every tracker reading Health wrote: how a later line knows the reading is its own. */
export const HEALTH_NOTE = 'from Health';

export interface HealthApplied {
  /** True when at least one number was kept (already there counts). */
  ok: boolean;
  /** One plain line per number kept ("steps 11,352"). */
  kept: string[];
  /** One plain line per number not kept, and why. */
  refused: string[];
  /** The day the line was for; undefined when its date was refused. */
  date?: string;
  /** Keys not known here, left alone. */
  ignored: string[];
  /** How many stored numbers this line changed: 0 when it was already in. */
  changed: number;
}

export interface HealthOpts {
  /** Today's game day; read from the profile's rollover when absent. */
  today?: string;
  now?: Date;
}

/**
 * Reads and files one line. Null when the text is not a Health line (so the caller treats it as any
 * other line). Never throws for bad values: they come back in `refused`.
 */
export async function applyHealthLine(text: string, opts: HealthOpts = {}): Promise<HealthApplied | null> {
  const today = opts.today ?? todayKey((await profileRepo.get())?.settings.rolloverHour, opts.now ?? new Date());
  const parsed = parseHealthLine(text, today);
  if (!parsed) return null;
  const out: HealthApplied = { ok: !!parsed.date, kept: [], refused: [...parsed.refused], date: parsed.date, ignored: parsed.ignored, changed: 0 };
  const date = parsed.date;
  if (!date) return out;

  const entries = HEALTH_KEYS.flatMap((info) => {
    const v = parsed.values[info.key];
    return v === undefined ? [] : [{ info, value: v }];
  });
  if (!entries.length) return out;

  await db.transaction('rw', [db.dayLogs, db.trackers, db.trackerEntries], async () => {
    // The day log, in one write.
    const logged = entries.filter((e) => e.info.log);
    if (logged.length) {
      const log = await dayLogRepo.get(date);
      const marker: NonNullable<DayLog['fromHealth']> = { ...(log?.fromHealth ?? {}) };
      const changes: Partial<DayLog> = {};
      for (const { info, value } of logged) {
        const field = info.log as HealthLogField;
        const current = log?.[field];
        const ours = current !== undefined && marker[field] === current;
        if (current !== undefined && !ours) {
          if (current === value) out.kept.push(`${healthValueText(info.key, value)} (already there)`);
          else out.refused.push(`${healthValueText(info.key, value)}: you entered ${current} that day, kept yours`);
          continue;
        }
        out.kept.push(healthValueText(info.key, value));
        if (current === value) continue;
        changes[field] = value;
        marker[field] = value;
        out.changed++;
      }
      if (Object.keys(changes).length) await dayLogRepo.update(date, { ...changes, fromHealth: marker });
    }

    // Tracker readings: one per day.
    for (const { info, value } of entries.filter((e) => e.info.tracker)) {
      const { tracker } = await trackerRepo.ensure({ name: info.tracker!, unit: info.unit, area: 'body' });
      const rows = await db.trackerEntries.where('[trackerId+date]').equals([tracker.id, date]).toArray();
      const own = rows.filter((r) => r.note !== HEALTH_NOTE);
      if (own.length) {
        out.refused.push(`${healthValueText(info.key, value)}: you entered a reading that day, kept yours`);
        continue;
      }
      out.kept.push(healthValueText(info.key, value));
      const mine = rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const last = mine.at(-1);
      if (last && last.value === value && mine.length === 1) continue;
      if (last) {
        await trackerRepo.updateEntry(last.id, { value });
        for (const extra of mine.slice(0, -1)) await trackerRepo.removeEntry(extra.id);
      } else {
        await trackerRepo.addEntry(tracker.id, { date, value, note: HEALTH_NOTE });
      }
      out.changed++;
    }
  });
  out.ok = out.kept.length > 0;
  return out;
}

/** One day as the Health screen and the prompt see it: each number and whether Health wrote it. */
export interface HealthDay {
  date: string;
  values: { key: HealthKey; value: number; fromHealth: boolean }[];
}

/** The tracker names Health writes to. */
const TRACKER_KEYS = HEALTH_KEYS.filter((k) => k.tracker);

/**
 * The Health numbers of the days from `from` to `to` (inclusive), newest first: the day-log numbers
 * (his own too, marked) and Health's tracker readings. Days with none of them are left out.
 */
export async function healthDays(from: string, to: string): Promise<HealthDay[]> {
  const logs = await db.dayLogs.where('date').between(from, to, true, true).toArray();
  const byDate = new Map<string, HealthDay>();
  const day = (date: string) => {
    let d = byDate.get(date);
    if (!d) byDate.set(date, (d = { date, values: [] }));
    return d;
  };
  for (const log of logs) {
    for (const info of HEALTH_KEYS) {
      if (!info.log) continue;
      const v = log[info.log];
      if (typeof v !== 'number' || !Number.isFinite(v)) continue;
      day(log.date).values.push({ key: info.key, value: v, fromHealth: log.fromHealth?.[info.log] === v });
    }
  }
  const trackers = await db.trackers.toArray();
  for (const info of TRACKER_KEYS) {
    const t = trackers.find((x) => x.name.trim().toLowerCase() === info.tracker!.toLowerCase());
    if (!t) continue;
    const rows = (await trackerRepo.entries(t.id, { from, to })).filter((e) => e.note === HEALTH_NOTE);
    const lastByDate = new Map<string, number>();
    for (const e of rows) lastByDate.set(e.date, e.value);
    for (const [date, value] of lastByDate) day(date).values.push({ key: info.key, value, fromHealth: true });
  }
  const order = HEALTH_KEYS.map((k) => k.key);
  return [...byDate.values()]
    .map((d) => ({ ...d, values: d.values.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key)) }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** "steps 11,352 · sleep 6.5 h", Health's numbers only unless `all`. */
export function healthDayText(d: HealthDay, all = false): string {
  return d.values
    .filter((v) => all || v.fromHealth)
    .map((v) => `${healthValueText(v.key, v.value)}${all && !v.fromHealth ? ' (his own)' : ''}`)
    .join(' · ');
}
