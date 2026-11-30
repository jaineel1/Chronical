/**
 * Trackers and their readings. A tracker is found by its name (case and spacing ignored), so
 * "bench press 62.5" keeps adding to the one line instead of starting a new tracker each time.
 */
import { db } from './db';
import { stamp } from './repo';
import type { AreaId, DayLog, Tracker, TrackerEntry } from './types';
import { nowIso } from '@/lib/dates';

export const TRACKER_NAME_CHARS = 48;
export const TRACKER_UNIT_CHARS = 12;
export const TRACKER_NOTE_CHARS = 120;

/** The day-log numbers a tracker can read its readings from (`Tracker.source`). */
export const TRACKER_SOURCES = ['weightKg', 'sleepHours', 'steps', 'screenMin', 'waterL', 'deepWorkHours'] as const;
export type TrackerSource = (typeof TRACKER_SOURCES)[number];

export function isTrackerSource(v: unknown): v is TrackerSource {
  return typeof v === 'string' && (TRACKER_SOURCES as readonly string[]).includes(v);
}

/** A reading as every reader sees it: an entry of the tracker's own, or a day-log number. */
export interface TrackerReading {
  date: string;
  value: number;
  note?: string;
  /** The entry's id; absent for readings that come from the day log. */
  id?: string;
  /** When the entry was last written (ISO); absent for day-log readings. */
  at?: string;
}

/** What two tracker names are compared by. */
export function trackerKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export interface TrackerDraft {
  name: string;
  unit?: string;
  area?: AreaId;
  better?: Tracker['better'];
  target?: number;
  targetDate?: string;
}

export interface EntryDraft {
  date: string;
  value: number;
  note?: string;
}

function clean(draft: TrackerDraft): TrackerDraft {
  return {
    name: draft.name.trim().replace(/\s+/g, ' ').slice(0, TRACKER_NAME_CHARS),
    unit: draft.unit?.trim().slice(0, TRACKER_UNIT_CHARS) || undefined,
    area: draft.area,
    better: draft.better,
    target: Number.isFinite(draft.target) ? draft.target : undefined,
    targetDate: draft.targetDate,
  };
}

export const trackerRepo = {
  /** Trackers by name. Archived ones only on request. */
  async list(opts: { archived?: boolean } = {}): Promise<Tracker[]> {
    const rows = await db.trackers.toArray();
    return rows.filter((t) => !!t.archivedAt === !!opts.archived).sort((a, b) => a.name.localeCompare(b.name));
  },
  get(id: string): Promise<Tracker | undefined> {
    return db.trackers.get(id);
  },
  /** The tracker with this name, archived or not. */
  async byName(name: string): Promise<Tracker | undefined> {
    const key = trackerKey(name);
    if (!key) return undefined;
    return (await db.trackers.toArray()).find((t) => trackerKey(t.name) === key);
  },
  /**
   * The tracker with this name, made if it is not there. Fields given for a tracker that exists fill
   * in what it lacks and never write over what is set (use `update` for that). An archived one comes back.
   */
  async ensure(draft: TrackerDraft): Promise<{ tracker: Tracker; created: boolean }> {
    const d = clean(draft);
    if (!d.name) throw new Error('A tracker needs a name.');
    return db.transaction('rw', db.trackers, async () => {
      const existing = (await db.trackers.toArray()).find((t) => trackerKey(t.name) === trackerKey(d.name));
      if (!existing) {
        const tracker = stamp<Tracker>({ name: d.name, unit: d.unit, area: d.area, better: d.better, target: d.target, targetDate: d.targetDate });
        await db.trackers.put(tracker);
        return { tracker, created: true };
      }
      const { archivedAt: gone, ...kept } = existing;
      const filled: Tracker = {
        ...kept,
        unit: existing.unit ?? d.unit,
        area: existing.area ?? d.area,
        better: existing.better ?? d.better,
        target: existing.target ?? d.target,
        targetDate: existing.targetDate ?? d.targetDate,
      };
      const changed =
        !!gone ||
        filled.unit !== existing.unit ||
        filled.area !== existing.area ||
        filled.better !== existing.better ||
        filled.target !== existing.target ||
        filled.targetDate !== existing.targetDate;
      if (!changed) return { tracker: existing, created: false };
      const tracker: Tracker = { ...filled, updatedAt: nowIso() };
      await db.trackers.put(tracker);
      return { tracker, created: false };
    });
  },
  async update(id: string, changes: Partial<Pick<Tracker, 'name' | 'unit' | 'area' | 'better' | 'target' | 'targetDate' | 'sum' | 'targetFrom' | 'source'>>): Promise<Tracker | undefined> {
    return db.transaction('rw', db.trackers, async () => {
      const tracker = await db.trackers.get(id);
      if (!tracker) return undefined;
      const next: Tracker = { ...tracker, ...changes, updatedAt: nowIso() };
      await db.trackers.put(next);
      return next;
    });
  },
  async archive(id: string): Promise<void> {
    await db.transaction('rw', db.trackers, async () => {
      const tracker = await db.trackers.get(id);
      if (tracker && !tracker.archivedAt) await db.trackers.put({ ...tracker, archivedAt: nowIso(), updatedAt: nowIso() });
    });
  },
  /** Brings an archived tracker back. */
  async restore(id: string): Promise<void> {
    await db.transaction('rw', db.trackers, async () => {
      const tracker = await db.trackers.get(id);
      if (!tracker?.archivedAt) return;
      const { archivedAt: _gone, ...kept } = tracker;
      void _gone;
      await db.trackers.put({ ...kept, updatedAt: nowIso() });
    });
  },
  /** A tracker that reads a day-log number, made the first time it is asked for. Never two for one source. */
  async ensureSource(source: TrackerSource, draft: TrackerDraft): Promise<{ tracker: Tracker; created: boolean }> {
    return db.transaction('rw', db.trackers, async () => {
      const existing = (await db.trackers.toArray()).find((t) => t.source === source);
      if (existing) return { tracker: existing, created: false };
      const d = clean(draft);
      const tracker = stamp<Tracker>({ name: d.name, unit: d.unit, area: d.area, better: d.better, source });
      await db.trackers.put(tracker);
      return { tracker, created: true };
    });
  },
  /**
   * Every reading of a tracker, oldest first, optionally between two day keys (inclusive): its own
   * entries, or for a tracker with a `source` the day logs that hold that number.
   */
  async readings(tracker: Pick<Tracker, 'id' | 'source'>, range: { from?: string; to?: string } = {}): Promise<TrackerReading[]> {
    if (tracker.source) {
      if (!isTrackerSource(tracker.source)) return [];
      const key = tracker.source as keyof DayLog;
      const logs = await db.dayLogs
        .where('date')
        .between(range.from ?? '0000-00-00', range.to ?? '9999-99-99', true, true)
        .toArray();
      return logs
        .map((l) => ({ date: l.date, value: l[key] }))
        .filter((r): r is { date: string; value: number } => typeof r.value === 'number' && Number.isFinite(r.value))
        .sort((a, b) => a.date.localeCompare(b.date));
    }
    const rows = await trackerRepo.entries(tracker.id, range);
    return rows.map((e) => ({ date: e.date, value: e.value, note: e.note, id: e.id, at: e.updatedAt }));
  },
  /** The last reading kept on one day, if any. */
  async latestOn(trackerId: string, date: string): Promise<TrackerEntry | undefined> {
    const rows = await db.trackerEntries.where('[trackerId+date]').equals([trackerId, date]).toArray();
    return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1);
  },
  /** One more reading. Several on a day are kept as they come. */
  async addEntry(trackerId: string, draft: EntryDraft): Promise<TrackerEntry> {
    if (!Number.isFinite(draft.value)) throw new Error('A reading needs a number.');
    const note = draft.note?.trim().slice(0, TRACKER_NOTE_CHARS) || undefined;
    return db.transaction('rw', db.trackerEntries, async () => {
      const entry = stamp<TrackerEntry>({ trackerId, date: draft.date, value: draft.value, note });
      // Readings are ordered by when they were made. Two made in the same millisecond (three sets in one
      // message) would have no order, so a reading is always stamped after the tracker's latest one.
      const rows = await db.trackerEntries.where('trackerId').equals(trackerId).toArray();
      const latest = rows.reduce((max, e) => (e.createdAt > max ? e.createdAt : max), '');
      if (latest && entry.createdAt <= latest) {
        const next = new Date(new Date(latest).getTime() + 1).toISOString();
        entry.createdAt = next;
        entry.updatedAt = next;
      }
      await db.trackerEntries.put(entry);
      return entry;
    });
  },
  /** Readings of one tracker, oldest first, optionally between two day keys (inclusive). */
  async entries(trackerId: string, range: { from?: string; to?: string } = {}): Promise<TrackerEntry[]> {
    const rows = await db.trackerEntries.where('trackerId').equals(trackerId).toArray();
    return rows
      .filter((e) => (!range.from || e.date >= range.from) && (!range.to || e.date <= range.to))
      .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  },
  async updateEntry(id: string, changes: Partial<Pick<TrackerEntry, 'date' | 'value' | 'note'>>): Promise<void> {
    await db.transaction('rw', db.trackerEntries, async () => {
      const entry = await db.trackerEntries.get(id);
      if (entry) await db.trackerEntries.put({ ...entry, ...changes, updatedAt: nowIso() });
    });
  },
  async removeEntry(id: string): Promise<void> {
    await db.trackerEntries.delete(id);
  },
};
