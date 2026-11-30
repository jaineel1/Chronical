/**
 * The to-do list: things to do with no clock time (errands, calls, "someday"). Each to-do is its own
 * row, so his phone and laptop merge them one by one. Dated things live in `dated` (coming up), not here.
 */
import { db } from './db';
import { patch, stamp } from './repo';
import type { Todo } from './types';
import { DEFAULT_ROLLOVER_HOUR, nowIso, todayKey } from '@/lib/dates';

export const TODO_TEXT_CHARS = 160;
export const TODO_LIST_CHARS = 24;
export const TODO_NOTE_CHARS = 300;
/** Priority 1 (must) to 3 (whenever); a to-do without one counts as 2. */
export const DEFAULT_PRIORITY = 2;

export interface TodoDraft {
  text: string;
  due?: string;
  list?: string;
  priority?: number;
  by?: Todo['by'];
  note?: string;
}

/** The words of a to-do, for telling twins apart: lower case, letters and digits, single spaces. */
export function todoKey(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanText(text: string | undefined): string | undefined {
  const s = (text ?? '').trim().replace(/\s+/g, ' ').slice(0, TODO_TEXT_CHARS);
  return s || undefined;
}

/** A list name in his words, lower case; undefined for none. */
export function cleanList(list: string | undefined): string | undefined {
  const s = (list ?? '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, TODO_LIST_CHARS);
  return s || undefined;
}

export function cleanPriority(p: number | undefined): number | undefined {
  if (typeof p !== 'number' || !Number.isFinite(p)) return undefined;
  return Math.min(3, Math.max(1, Math.round(p)));
}

function cleanDue(due: string | undefined): string | undefined {
  return due && /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : undefined;
}

export function priorityOf(t: Todo): number {
  return t.priority ?? DEFAULT_PRIORITY;
}

/** Most urgent first: a due day before none (earliest first), then priority, then the oldest. */
export function byUrgency(a: Todo, b: Todo): number {
  if (a.due && b.due && a.due !== b.due) return a.due.localeCompare(b.due);
  if (a.due && !b.due) return -1;
  if (!a.due && b.due) return 1;
  return priorityOf(a) - priorityOf(b) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}

export interface AddResult {
  todo: Todo;
  /** False when an open to-do with the same words was already there (it is returned unchanged). */
  added: boolean;
}

export const todoRepo = {
  /** Adds a to-do, unless an open one has the same words: then that one comes back with `added: false`. */
  async add(draft: TodoDraft): Promise<AddResult> {
    const text = cleanText(draft.text);
    if (!text) throw new Error('A to-do needs its words.');
    const key = todoKey(text);
    return db.transaction('rw', db.todos, async () => {
      const twin = (await db.todos.toArray()).find((t) => !t.doneAt && todoKey(t.text) === key);
      if (twin) return { todo: twin, added: false };
      const due = cleanDue(draft.due);
      const list = cleanList(draft.list);
      const priority = cleanPriority(draft.priority);
      const note = draft.note?.trim().slice(0, TODO_NOTE_CHARS);
      const row = stamp<Todo>({
        text,
        ...(due ? { due } : {}),
        ...(list ? { list } : {}),
        ...(priority !== undefined ? { priority } : {}),
        ...(draft.by ? { by: draft.by } : {}),
        ...(note ? { note } : {}),
      });
      await db.todos.put(row);
      return { todo: row, added: true };
    });
  },

  async get(id: string): Promise<Todo | undefined> {
    return db.todos.get(id);
  },

  async setDone(id: string, done: boolean, at: string = nowIso()): Promise<Todo | undefined> {
    return patch(db.todos, id, { doneAt: done ? at : undefined });
  },

  async setText(id: string, text: string): Promise<Todo | undefined> {
    const t = cleanText(text);
    if (!t) throw new Error('A to-do needs its words.');
    return patch(db.todos, id, { text: t });
  },

  /** A day key, or undefined to clear it. */
  async setDue(id: string, due: string | undefined): Promise<Todo | undefined> {
    return patch(db.todos, id, { due: cleanDue(due) });
  },

  async setList(id: string, list: string | undefined): Promise<Todo | undefined> {
    return patch(db.todos, id, { list: cleanList(list) });
  },

  async setPriority(id: string, priority: number | undefined): Promise<Todo | undefined> {
    return patch(db.todos, id, { priority: cleanPriority(priority) });
  },

  async remove(id: string): Promise<Todo | undefined> {
    const row = await db.todos.get(id);
    await db.todos.delete(id);
    return row;
  },

  /** Puts a removed row back as it was (the screen's undo). */
  async restore(row: Todo): Promise<void> {
    await db.todos.put({ ...row, updatedAt: nowIso() });
  },

  /** Open to-dos, most urgent first. */
  async open(): Promise<Todo[]> {
    return (await db.todos.toArray()).filter((t) => !t.doneAt).sort(byUrgency);
  },

  /** To-dos ticked on the game day `day` or later, the latest first. */
  async doneSince(day: string, rolloverHour = DEFAULT_ROLLOVER_HOUR): Promise<Todo[]> {
    const rows = await db.todos.where('doneAt').above('').toArray();
    return rows
      .filter((t) => !!t.doneAt && todayKey(rolloverHour, new Date(t.doneAt)) >= day)
      .sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? ''));
  },

  /** Done ones, the latest first, at most `limit`. */
  async done(limit = 50): Promise<Todo[]> {
    const rows = await db.todos.where('doneAt').above('').toArray();
    return rows.sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? '')).slice(0, limit);
  },
};
