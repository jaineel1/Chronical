/**
 * What is coming up: everything with a date that is not a routine. One row each, so two devices
 * never write over each other's items, and nothing leaves the list until it is done or dropped.
 */
import { db } from './db';
import { stamp } from './repo';
import type { AreaId, DatedItem, DatedKind } from './types';
import { nowIso } from '@/lib/dates';

export const DATED_TEXT_CHARS = 140;
export const DATED_PERSON_CHARS = 60;

export interface DatedDraft {
  text: string;
  date: string;
  kind?: DatedKind;
  time?: string;
  hoursLeft?: number;
  area?: AreaId;
  person?: string;
}

/** Earliest first; on one day, timed items in clock order, then the untimed ones as they were made. */
export function byWhen(a: DatedItem, b: DatedItem): number {
  return a.date.localeCompare(b.date) || (a.time ?? '99:99').localeCompare(b.time ?? '99:99') || a.createdAt.localeCompare(b.createdAt);
}

/** Still owed: neither done nor dropped. */
export function isOpen(item: DatedItem): boolean {
  return !item.doneAt && !item.droppedAt;
}

export const datedRepo = {
  async add(draft: DatedDraft): Promise<DatedItem> {
    const text = draft.text.trim().replace(/\s+/g, ' ').slice(0, DATED_TEXT_CHARS);
    if (!text) throw new Error('Say what it is.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) throw new Error('It needs a date.');
    const item = stamp<DatedItem>({
      text,
      kind: draft.kind ?? 'other',
      date: draft.date,
      time: draft.time,
      hoursLeft: draft.hoursLeft !== undefined && Number.isFinite(draft.hoursLeft) && draft.hoursLeft >= 0 ? draft.hoursLeft : undefined,
      area: draft.area,
      person: draft.person?.trim().slice(0, DATED_PERSON_CHARS) || undefined,
    });
    await db.dated.put(item);
    return item;
  },
  get(id: string): Promise<DatedItem | undefined> {
    return db.dated.get(id);
  },
  /** Items in date order. `open: true` leaves out what is done or dropped; `from` and `to` are day keys, inclusive. */
  async list(opts: { from?: string; to?: string; open?: boolean } = {}): Promise<DatedItem[]> {
    const rows = await db.dated.toArray();
    return rows
      .filter((i) => (!opts.from || i.date >= opts.from) && (!opts.to || i.date <= opts.to) && (!opts.open || isOpen(i)))
      .sort(byWhen);
  },
  /** Everything still owed: open items dated before `date` (overdue) and from `date` on, each in date order. */
  async owed(date: string): Promise<{ overdue: DatedItem[]; ahead: DatedItem[] }> {
    const open = (await db.dated.toArray()).filter(isOpen).sort(byWhen);
    return { overdue: open.filter((i) => i.date < date), ahead: open.filter((i) => i.date >= date) };
  },
  /** Change fields of one item. Returns it as stored, or undefined when it is gone. */
  async update(id: string, changes: Partial<Pick<DatedItem, 'text' | 'kind' | 'date' | 'time' | 'hoursLeft' | 'area' | 'person'>>): Promise<DatedItem | undefined> {
    return db.transaction('rw', db.dated, async () => {
      const item = await db.dated.get(id);
      if (!item) return undefined;
      const next: DatedItem = { ...item, ...changes, updatedAt: nowIso() };
      await db.dated.put(next);
      return next;
    });
  },
  /** Tick it, or bring it back. Done also clears a drop. */
  async setDone(id: string, done: boolean): Promise<DatedItem | undefined> {
    return db.transaction('rw', db.dated, async () => {
      const item = await db.dated.get(id);
      if (!item) return undefined;
      const { doneAt: _done, droppedAt: _dropped, ...kept } = item;
      const next: DatedItem = done ? { ...kept, doneAt: nowIso(), updatedAt: nowIso() } : { ...kept, updatedAt: nowIso() };
      await db.dated.put(next);
      return next;
    });
  },
  /** Not happening any more. The row stays, so the history says it was let go and when. */
  async drop(id: string): Promise<DatedItem | undefined> {
    return db.transaction('rw', db.dated, async () => {
      const item = await db.dated.get(id);
      if (!item) return undefined;
      const { doneAt: _done, ...kept } = item;
      const next: DatedItem = { ...kept, droppedAt: nowIso(), updatedAt: nowIso() };
      await db.dated.put(next);
      return next;
    });
  },
  /** Delete for good. Only the player does this, from the item itself. */
  async remove(id: string): Promise<void> {
    await db.dated.delete(id);
  },
};

/** What was done or dropped, most recently closed first: the screen's "Done and dropped". */
export async function closedDated(limit = 30): Promise<DatedItem[]> {
  const rows = (await db.dated.toArray()).filter((i) => !isOpen(i));
  const when = (i: DatedItem) => i.doneAt ?? i.droppedAt ?? i.updatedAt;
  return rows.sort((a, b) => when(b).localeCompare(when(a))).slice(0, limit);
}
