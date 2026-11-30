/**
 * What is settled about a goal: things to do, things not to do, and Claude's recommendations. One row
 * per line, so lines added on two devices both survive a merge. A line said twice for the same goal
 * and kind is one line.
 */
import { db } from './db';
import { stamp } from './repo';
import type { GoalNote, GoalNoteKind } from './types';
import { nowIso } from '@/lib/dates';

export const GOAL_NOTE_CHARS = 200;
/** Open lines one goal keeps per kind; the oldest open one closes as dropped when a new one would pass it. */
export const GOAL_NOTE_MAX = 12;

/** What two lines are compared by. */
export function noteKey(text: string): string {
  return text.trim().toLowerCase().replace(/[.!\s]+$/g, '').replace(/\s+/g, ' ');
}

export function isOpen(n: GoalNote): boolean {
  return !n.closedAt;
}

/** Oldest first. */
function byAge(a: GoalNote, b: GoalNote): number {
  return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}

export interface GoalNoteDraft {
  goalId: string;
  kind: GoalNoteKind;
  text: string;
  from?: GoalNote['from'];
  date: string;
}

export const goalNoteRepo = {
  /** Every line of one goal, oldest first; of all goals when no id is given. */
  async list(goalId?: string): Promise<GoalNote[]> {
    const rows = goalId ? await db.goalNotes.where('goalId').equals(goalId).toArray() : await db.goalNotes.toArray();
    return rows.sort(byAge);
  },

  async open(goalId?: string): Promise<GoalNote[]> {
    return (await goalNoteRepo.list(goalId)).filter(isOpen);
  },

  /**
   * Add a line. An open line with the same words for the same goal and kind is returned as it is
   * (`added: false`); a closed one with the same words opens again.
   */
  async add(draft: GoalNoteDraft): Promise<{ note: GoalNote; added: boolean }> {
    const text = draft.text.trim().replace(/\s+/g, ' ').slice(0, GOAL_NOTE_CHARS);
    if (!text) throw new Error('A line for a goal needs words.');
    return db.transaction('rw', db.goalNotes, async () => {
      const same = (await db.goalNotes.where('goalId').equals(draft.goalId).toArray()).filter((n) => n.kind === draft.kind);
      const twin = same.find((n) => noteKey(n.text) === noteKey(text));
      if (twin) {
        if (isOpen(twin)) return { note: twin, added: false };
        const again: GoalNote = { ...twin, date: draft.date, updatedAt: nowIso() };
        delete again.closedAt;
        delete again.outcome;
        await db.goalNotes.put(again);
        return { note: again, added: true };
      }
      const open = same.filter(isOpen).sort(byAge);
      for (const old of open.slice(0, Math.max(0, open.length - GOAL_NOTE_MAX + 1))) {
        await db.goalNotes.put({ ...old, closedAt: nowIso(), outcome: 'dropped', updatedAt: nowIso() });
      }
      const note = stamp<GoalNote>({ goalId: draft.goalId, kind: draft.kind, text, date: draft.date, ...(draft.from ? { from: draft.from } : {}) });
      await db.goalNotes.put(note);
      return { note, added: true };
    });
  },

  /** Close a line: a recommendation taken ('done') or a line that no longer holds ('dropped'). */
  async close(id: string, outcome: NonNullable<GoalNote['outcome']>): Promise<GoalNote | undefined> {
    return db.transaction('rw', db.goalNotes, async () => {
      const row = await db.goalNotes.get(id);
      if (!row) return undefined;
      const next: GoalNote = { ...row, closedAt: row.closedAt ?? nowIso(), outcome, updatedAt: nowIso() };
      await db.goalNotes.put(next);
      return next;
    });
  },

  async reopen(id: string): Promise<GoalNote | undefined> {
    return db.transaction('rw', db.goalNotes, async () => {
      const row = await db.goalNotes.get(id);
      if (!row) return undefined;
      const next: GoalNote = { ...row, updatedAt: nowIso() };
      delete next.closedAt;
      delete next.outcome;
      await db.goalNotes.put(next);
      return next;
    });
  },

  async setText(id: string, text: string): Promise<GoalNote | undefined> {
    const clean = text.trim().replace(/\s+/g, ' ').slice(0, GOAL_NOTE_CHARS);
    if (!clean) return undefined;
    return db.transaction('rw', db.goalNotes, async () => {
      const row = await db.goalNotes.get(id);
      if (!row) return undefined;
      const next: GoalNote = { ...row, text: clean, updatedAt: nowIso() };
      await db.goalNotes.put(next);
      return next;
    });
  },
};
