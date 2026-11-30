/** The lines of one goal as text for Claude, for `look goal`. Imports nothing from the console. */
import { goalNoteRepo } from '@/data/goalNoteRepo';
import { goalNotesText } from './lib';

/** What is settled about a goal, or an empty string when it has no lines at all. */
export async function goalLinesText(goal: { id: string; title: string }): Promise<string> {
  const notes = await goalNoteRepo.list(goal.id);
  return notes.length ? goalNotesText(goal, notes) : '';
}
