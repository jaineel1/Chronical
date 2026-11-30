/**
 * Money that went out or came in, one row per line he said (or typed). Amounts are rupees, positive,
 * at most `SPEND_MAX`. Categories are his word, lower case. Left out of prompts and the digest when
 * `settings.excludeMoney` (the money part and screen check that; this file only stores).
 */
import { db } from './db';
import { patch, stamp } from './repo';
import type { Spend } from './types';
import { addDays, monthKey } from '@/lib/dates';

/** The largest amount one line may hold, in rupees. */
export const SPEND_MAX = 10_000_000;
export const SPEND_TEXT_CHARS = 120;
export const SPEND_CATEGORY_CHARS = 24;

export interface SpendDraft {
  date: string;
  amount: number;
  kind?: Spend['kind'];
  category?: string;
  text?: string;
  by?: Spend['by'];
}

/** A rupee amount rounded to the paisa, or undefined when it is not a positive number up to SPEND_MAX. */
export function cleanAmount(v: unknown): number | undefined {
  if (typeof v === 'boolean' || v === null || v === undefined || v === '') return undefined;
  const n = typeof v === 'string' ? Number(v.replace(/[₹,\s]/g, '')) : Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > SPEND_MAX) return undefined;
  return Math.round(n * 100) / 100;
}

/** His word for it: lower case, single spaces, short. Undefined when empty. */
export function cleanCategory(v: string | undefined): string | undefined {
  const s = (v ?? '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, SPEND_CATEGORY_CHARS).trim();
  return s || undefined;
}

function cleanText(v: string | undefined): string | undefined {
  const s = (v ?? '').trim().replace(/\s+/g, ' ').slice(0, SPEND_TEXT_CHARS).trim();
  return s || undefined;
}

/** Oldest first within a day, days in order. */
function byDay(a: Spend, b: Spend): number {
  return a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}

/** The first and last day keys of a month 'YYYY-MM'. */
export function monthRange(month: string): { from: string; to: string } {
  const from = `${month}-01`;
  const [y, m] = month.split('-').map(Number);
  const next = `${(m ?? 1) === 12 ? (y ?? 1970) + 1 : y}-${String(((m ?? 1) % 12) + 1).padStart(2, '0')}-01`;
  return { from, to: addDays(next, -1) };
}

/** The month before or after 'YYYY-MM'. */
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const i = (y ?? 1970) * 12 + ((m ?? 1) - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}

export interface MonthTotals {
  month: string;
  out: number;
  in: number;
  /** Money out by category, largest first; lines without one are under 'other'. */
  categories: { category: string; amount: number }[];
  lines: number;
}

/** Totals of a list of lines (pure). */
export function totalsOf(month: string, rows: readonly Spend[]): MonthTotals {
  let out = 0;
  let inn = 0;
  const cats = new Map<string, number>();
  for (const r of rows) {
    if (r.kind === 'in') inn += r.amount;
    else {
      out += r.amount;
      const c = r.category ?? 'other';
      cats.set(c, (cats.get(c) ?? 0) + r.amount);
    }
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  const categories = [...cats.entries()].map(([category, amount]) => ({ category, amount: round(amount) })).sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category));
  return { month, out: round(out), in: round(inn), categories, lines: rows.length };
}

export const spendRepo = {
  async add(draft: SpendDraft): Promise<Spend> {
    const amount = cleanAmount(draft.amount);
    if (amount === undefined) throw new Error(`An amount is a number of rupees above 0 and at most ${SPEND_MAX}.`);
    const category = cleanCategory(draft.category);
    const text = cleanText(draft.text);
    const row = stamp<Spend>({
      date: draft.date,
      amount,
      kind: draft.kind === 'in' ? 'in' : 'out',
      ...(category ? { category } : {}),
      ...(text ? { text } : {}),
      ...(draft.by ? { by: draft.by } : {}),
    });
    await db.spends.put(row);
    return row;
  },

  /** Change a line. An amount that is not valid throws; an empty category or text clears it. */
  async update(id: string, changes: Partial<Pick<Spend, 'date' | 'amount' | 'kind' | 'category' | 'text'>>): Promise<Spend | undefined> {
    const next: Partial<Spend> = {};
    if (changes.amount !== undefined) {
      const amount = cleanAmount(changes.amount);
      if (amount === undefined) throw new Error(`An amount is a number of rupees above 0 and at most ${SPEND_MAX}.`);
      next.amount = amount;
    }
    if (changes.date !== undefined) next.date = changes.date;
    if (changes.kind !== undefined) next.kind = changes.kind === 'in' ? 'in' : 'out';
    if ('category' in changes) next.category = cleanCategory(changes.category);
    if ('text' in changes) next.text = cleanText(changes.text);
    return patch(db.spends, id, next);
  },

  /** Removes a line and returns it, so the screen can put it back. */
  async remove(id: string): Promise<Spend | undefined> {
    return db.transaction('rw', db.spends, async () => {
      const row = await db.spends.get(id);
      if (row) await db.spends.delete(id);
      return row;
    });
  },

  /** Puts a removed line back as it was (undo). */
  async restore(row: Spend): Promise<void> {
    await db.spends.put(row);
  },

  async forDay(date: string): Promise<Spend[]> {
    return (await db.spends.where('date').equals(date).toArray()).sort(byDay);
  },

  /** From `from` to `to`, both included, oldest first. */
  async between(from: string, to: string): Promise<Spend[]> {
    return (await db.spends.where('date').between(from, to, true, true).toArray()).sort(byDay);
  },

  /** Out, in and the categories of a month 'YYYY-MM' (or any day key in it). */
  async monthTotals(month: string): Promise<MonthTotals> {
    const m = monthKey(month);
    const { from, to } = monthRange(m);
    return totalsOf(m, await spendRepo.between(from, to));
  },
};
