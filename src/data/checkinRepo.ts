/**
 * Check-ins on how he is: a mood from 1 to 5, the feelings he named and a line about why. Several a
 * day, each its own row. Nothing here is scored: no points, no streak, no penalty.
 */
import { db } from './db';
import { stamp } from './repo';
import type { Checkin } from './types';
import { nowIso } from '@/lib/dates';

export const CHECKIN_NOTE_CHARS = 600;
export const CHECKIN_FEELINGS_MAX = 6;
export const CHECKIN_FEELING_CHARS = 24;

export interface CheckinDraft {
  date: string;
  mood: number;
  energy?: number;
  feelings?: string[];
  note?: string;
  by?: Checkin['by'];
  /** ISO time; now when left out. */
  at?: string;
}

function scale(n: number | undefined): number | undefined {
  if (typeof n !== 'number' || !Number.isFinite(n)) return undefined;
  return Math.min(5, Math.max(1, Math.round(n)));
}

/** His words, tidied: lower case, no repeats, at most six. */
export function cleanFeelings(words: readonly string[] | undefined): string[] {
  const out: string[] = [];
  for (const w of words ?? []) {
    const word = String(w).trim().toLowerCase().replace(/\s+/g, ' ').slice(0, CHECKIN_FEELING_CHARS);
    if (word && !out.includes(word)) out.push(word);
    if (out.length === CHECKIN_FEELINGS_MAX) break;
  }
  return out;
}

/** Oldest first. */
function byTime(a: Checkin, b: Checkin): number {
  return a.at.localeCompare(b.at) || a.id.localeCompare(b.id);
}

export const checkinRepo = {
  async add(draft: CheckinDraft): Promise<Checkin> {
    const mood = scale(draft.mood);
    if (mood === undefined) throw new Error('A check-in needs a mood from 1 to 5.');
    const energy = scale(draft.energy);
    const feelings = cleanFeelings(draft.feelings);
    const note = draft.note?.trim().slice(0, CHECKIN_NOTE_CHARS);
    const row = stamp<Checkin>({
      date: draft.date,
      at: draft.at ?? nowIso(),
      mood,
      ...(energy !== undefined ? { energy } : {}),
      ...(feelings.length ? { feelings } : {}),
      ...(note ? { note } : {}),
      ...(draft.by ? { by: draft.by } : {}),
    });
    await db.checkins.put(row);
    return row;
  },

  /** The check-ins of one day, oldest first. */
  async forDay(date: string): Promise<Checkin[]> {
    return (await db.checkins.where('date').equals(date).toArray()).sort(byTime);
  },

  /** From `from` to `to`, both included, oldest first. */
  async between(from: string, to: string): Promise<Checkin[]> {
    return (await db.checkins.where('date').between(from, to, true, true).toArray()).sort(byTime);
  },

  async latest(): Promise<Checkin | undefined> {
    return (await db.checkins.toArray()).sort(byTime).pop();
  },

  async remove(id: string): Promise<void> {
    await db.checkins.delete(id);
  },
};
