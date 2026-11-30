import { beforeEach, describe, expect, it } from 'vitest';
import { datedRepo } from '@/data/datedRepo';
import { db } from '@/data/db';
import { profileRepo, resetAll, stamp } from '@/data/repo';
import { seedDemo } from '@/data/seed';
import type { StudySubject, Todo } from '@/data/types';
import { partLook, partLookKinds, partScreens } from '@/features/console/parts';
import { addDays, todayKey } from '@/lib/dates';
import { briefPart, lookBrief } from './part';

async function today() {
  return todayKey((await profileRepo.get())!.settings.rolloverHour);
}

describe('the brief part', () => {
  beforeEach(async () => {
    await seedDemo();
  });

  it('is registered: look kind brief and the screen brief', () => {
    expect(partLookKinds()).toContain('brief');
    expect(partScreens().brief).toEqual({ path: '/brief', label: 'Brief' });
    expect(partLook('brief')).toBe(briefPart.looks!.brief);
    expect(briefPart.fields).toBeUndefined();
    expect(briefPart.toolNotes!.length).toBeLessThanOrEqual(400);
    expect(/[a-z][A-Z]/.test(briefPart.toolNotes!)).toBe(false);
  });

  it('reads the demo: late, coming up, people and the rest, in one text', async () => {
    const text = await lookBrief();
    expect(text).toContain('Late and due today:');
    expect(text).toContain('- Send two references to the cafe owner (2 days late)');
    expect(text).toContain('Coming up:');
    expect(text).toContain('- Call with the dental clinic (tomorrow)');
    expect(text).toContain('People:');
    expect(text).toContain('- Mentor (21 days, usually 14)');
    for (const block of text.split(/\n(?=[A-Z][^\n]*:\n)/)) expect(block.split('\n').filter((l) => l.startsWith('- ') && !l.startsWith('- and ')).length).toBeLessThanOrEqual(5);
  });

  it('adds to-dos due or late, and exams in the next 14 days, read from their tables', async () => {
    const t = await today();
    await db.todos.bulkPut([stamp<Todo>({ text: 'Buy protein', due: t }), stamp<Todo>({ text: 'Renew bus pass', due: addDays(t, -1) })]);
    await db.studySubjects.put(stamp<StudySubject>({ name: 'Operating Systems', examDate: addDays(t, 10) }));
    await datedRepo.add({ text: 'Far one', date: addDays(t, 30) });
    const text = await lookBrief();
    expect(text).toContain('Renew bus pass (1 day late)');
    expect(text).toContain('Exam: Operating Systems (in 10 days)');
    expect(text).not.toContain('Far one');
  });

  it('says plainly when there is no game', async () => {
    await resetAll();
    await expect(lookBrief()).rejects.toThrow(/no game/);
  });
});
