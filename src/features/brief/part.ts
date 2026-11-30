/**
 * The briefing for Claude: one look kind, `brief`, that returns the same text the Brief screen shows, so
 * "brief me" is one look and no other reads. No fields, no writes, no context block (the prompt already
 * carries the day).
 */
import type { AssistantPart } from '@/features/console/partTypes';
import { briefText } from './build';
import { readBrief } from './read';

export async function lookBrief(): Promise<string> {
  const sections = await readBrief(new Date());
  if (!sections) throw new Error('There is no game yet, so there is nothing to brief.');
  return briefText(sections);
}

export const briefPart: AssistantPart = {
  id: 'brief',
  shelf: { label: 'Brief', path: '/brief' },
  looks: { brief: lookBrief },
  screens: { brief: { path: '/brief', label: 'Brief' } },
  describe: { look: 'brief: his briefing in one read (today, late and due, coming up, yesterday, people, the week).' },
  toolNotes:
    'look with what brief returns his whole briefing as the Brief screen shows it: today, late and due today, the next 7 days and exams in 14, yesterday, people overdue, the week. When he says brief me or asks how his day stands, one such look is enough: answer from it with no other reads.',
  examples: { looks: [{ what: 'brief' }] },
};
