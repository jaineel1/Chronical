/**
 * Push lines that an older build of the page kept as jots (it did not know them yet) are filed as what
 * they are and taken out of the talk, so Claude is never handed a month of commit lists to file. Runs
 * when the page opens; with nothing to take it writes nothing.
 */
import { db } from '@/data/db';
import { noteRepo } from '@/data/repo';
import { addDays } from '@/lib/dates';
import { TALK_NOTE_TITLE, parseTalk, takeJots } from '@/lib/prompt/talk';
import { applyPushLine, parsePushLine } from './pushLine';

/** How many days back a jot can still be waiting (the console carries unfiled jots this far). */
export const PUSH_JOT_DAYS = 3;

const isTalk = (n: { text: string }) => n.text.startsWith(TALK_NOTE_TITLE);

/** Files the push lines waiting as jots in the talks of today and the days before it. Returns how many it took. */
export async function filePushJots(today: string): Promise<number> {
  let taken = 0;
  for (let k = 0; k <= PUSH_JOT_DAYS; k++) {
    const day = addDays(today, -k);
    const note = (await db.notes.where('date').equals(day).toArray()).find((n) => n.kind === 'rant' && isTalk(n));
    if (!note) continue;
    const ours = (text: string) => parsePushLine(text, today) !== null;
    const lines = parseTalk(note.text).filter((t) => t.who === 'you' && t.jot && !t.photos?.length && ours(t.text)).map((t) => t.text);
    if (!lines.length) continue;
    // File first, then take them out: a line is in one place or both, never in neither.
    for (const line of lines) await applyPushLine(line, { today });
    await noteRepo.revise(day, 'rant', isTalk, (current) => takeJots(current, ours).text ?? '', { create: false });
    taken += lines.length;
  }
  return taken;
}
