/**
 * Which calendar event mirrors which thing of the game. One row per mirrored thing, found by its key
 * ('plan:<day>:<block id>', 'dated:<id>', 'routine:<id>:<day>', 'class:<id>:<day>'). Rows travel with
 * the game, so a second device knows what the first already put on the calendar.
 */
import { db } from './db';
import { stamp } from './repo';
import type { CalendarLink } from './types';
import { nowIso } from '@/lib/dates';

export type CalendarLinkDraft = Pick<CalendarLink, 'key' | 'date' | 'sent'> & Partial<Pick<CalendarLink, 'eventId' | 'calendarId' | 'unsure' | 'start'>>;

export const calendarLinkRepo = {
  async all(): Promise<CalendarLink[]> {
    return db.calendarLinks.toArray();
  },

  /** The link of one thing. Two devices can each have made one: the oldest is the one that counts. */
  async byKey(key: string): Promise<CalendarLink | undefined> {
    const rows = await db.calendarLinks.where('key').equals(key).toArray();
    return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))[0];
  },

  async onOrAfter(date: string): Promise<CalendarLink[]> {
    return db.calendarLinks.where('date').aboveOrEqual(date).toArray();
  },

  /** Write the link of `draft.key`: the existing row is updated, a new one is made otherwise. */
  async put(draft: CalendarLinkDraft): Promise<CalendarLink> {
    return db.transaction('rw', db.calendarLinks, async () => {
      const old = (await db.calendarLinks.where('key').equals(draft.key).toArray()).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
      const next: CalendarLink = old ? { ...old, ...draft, updatedAt: nowIso() } : stamp<CalendarLink>(draft);
      if (draft.unsure === undefined) delete next.unsure;
      await db.calendarLinks.put(next);
      return next;
    });
  },

  async remove(id: string): Promise<void> {
    await db.calendarLinks.delete(id);
  },

  /** Forget links of days before `date` (their events stay on the calendar). Returns how many went. */
  async clearBefore(date: string): Promise<number> {
    return db.calendarLinks.where('date').below(date).delete();
  },
};
