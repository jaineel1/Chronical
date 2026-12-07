/**
 * The supplements he takes. One row each: a name, the daily supplement check it goes with (morning,
 * night or both) and what one dose holds. A supplement is archived, never deleted, so the days it was
 * taken on keep their amounts.
 */
import { db } from './db';
import { patch, stamp } from './repo';
import type { Micros, Supplement } from './types';
import { nowIso } from '@/lib/dates';

export const SUPPLEMENT_NAME_CHARS = 60;
export const SUPPLEMENT_DOSE_CHARS = 40;
/** How many he can keep at once: a guard, not a goal. */
export const SUPPLEMENT_MAX = 20;

export interface SupplementDraft {
  name: string;
  slot: Supplement['slot'];
  dose?: string;
  micros?: Micros;
}

export const supplementRepo = {
  /** Every row, archived ones included, by name. */
  async all(): Promise<Supplement[]> {
    return db.supplements.orderBy('name').toArray();
  },
  async listActive(): Promise<Supplement[]> {
    return (await this.all()).filter((s) => !s.archivedAt);
  },
  async add(draft: SupplementDraft): Promise<Supplement> {
    const row = stamp<Supplement>({ name: draft.name, slot: draft.slot, dose: draft.dose, micros: draft.micros });
    await db.supplements.add(row);
    return row;
  },
  async update(id: string, change: Partial<SupplementDraft>): Promise<void> {
    await patch<Supplement>(db.supplements, id, change);
  },
  async archive(id: string): Promise<void> {
    const cur = await db.supplements.get(id);
    if (cur && !cur.archivedAt) await patch<Supplement>(db.supplements, id, { archivedAt: nowIso() });
  },
  /** Takes an archived supplement back as it was (the Undo of archive). */
  async restore(id: string): Promise<void> {
    await patch<Supplement>(db.supplements, id, { archivedAt: undefined });
  },
};
