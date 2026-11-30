/** Read-only live queries for the day's talk with the game master. */
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/data/db';
import type { Note } from '@/data/types';
import { TALK_NOTE_TITLE } from '@/lib/prompt/talk';

function isTalk(n: Note): boolean {
  return n.kind === 'rant' && n.text.startsWith(TALK_NOTE_TITLE);
}

/** The talk note for `date`, read once, for the writer that is about to add to it. */
export async function readTalkNote(date: string): Promise<Note | undefined> {
  return (await db.notes.where('date').equals(date).sortBy('at')).find(isTalk);
}

/** The note today's talk is kept in; null before the first line. */
export function useTalkNote(date: string): Note | null | undefined {
  return useLiveQuery(async () => (await db.notes.where('date').equals(date).sortBy('at')).find(isTalk) ?? null, [date]);
}
