import { beforeEach, describe, expect, it } from 'vitest';
import { calendarLinkRepo } from './calendarLinkRepo';
import { checkinRepo, cleanFeelings } from './checkinRepo';
import { TABLE_NAMES } from './db';
import { GOAL_NOTE_MAX, goalNoteRepo, isOpen } from './goalNoteRepo';
import { SCHEMA_VERSION } from './migrations';
import { exportBackup, importBackup, resetAll } from './repo';
import { seedDemo } from './seed';

beforeEach(async () => {
  await resetAll();
});

describe('the tables of schema 5', () => {
  it('are in the backup, so sync and the Claude account save carry them', async () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(5);
    for (const t of ['goalNotes', 'checkins', 'calendarLinks']) expect(TABLE_NAMES).toContain(t);
    await seedDemo();
    await goalNoteRepo.add({ goalId: 'g1', kind: 'do', text: 'Run on Sunday', date: '2026-11-29', from: 'you' });
    await checkinRepo.add({ date: '2026-11-29', mood: 4, feelings: ['Calm'], by: 'you' });
    await calendarLinkRepo.put({ key: 'dated:x', date: '2026-11-30', sent: 'abc', eventId: 'e1' });
    const file = await exportBackup();
    await resetAll();
    await importBackup(file, 'replace');
    expect(await goalNoteRepo.list('g1')).toHaveLength(1);
    expect((await checkinRepo.forDay('2026-11-29')).some((c) => c.feelings?.[0] === 'calm' && c.mood === 4)).toBe(true);
    expect((await calendarLinkRepo.byKey('dated:x'))?.eventId).toBe('e1');
  });
});

describe('goal notes', () => {
  it('keeps one line for the same words, reopens a closed one, and closes with an outcome', async () => {
    const a = await goalNoteRepo.add({ goalId: 'g', kind: 'dont', text: 'No two hard days in a row.', date: '2026-11-01' });
    const b = await goalNoteRepo.add({ goalId: 'g', kind: 'dont', text: '  no two hard days   in a row', date: '2026-11-02' });
    expect(a.added).toBe(true);
    expect(b.added).toBe(false);
    expect(b.note.id).toBe(a.note.id);
    // The same words as a different kind are another line.
    expect((await goalNoteRepo.add({ goalId: 'g', kind: 'do', text: 'No two hard days in a row', date: '2026-11-02' })).added).toBe(true);
    const closed = await goalNoteRepo.close(a.note.id, 'dropped');
    expect(closed?.outcome).toBe('dropped');
    expect((await goalNoteRepo.open('g')).map((n) => n.kind)).toEqual(['do']);
    const again = await goalNoteRepo.add({ goalId: 'g', kind: 'dont', text: 'No two hard days in a row', date: '2026-11-05' });
    expect(again.added).toBe(true);
    expect(again.note.id).toBe(a.note.id);
    expect(isOpen(again.note)).toBe(true);
    await expect(goalNoteRepo.add({ goalId: 'g', kind: 'do', text: '   ', date: '2026-11-05' })).rejects.toThrow();
  });

  it('holds at most a dozen open lines of a kind: the oldest closes as dropped', async () => {
    for (let i = 0; i < GOAL_NOTE_MAX + 2; i++) await goalNoteRepo.add({ goalId: 'g', kind: 'advice', text: `Try thing ${i}`, date: '2026-11-01', from: 'claude' });
    const open = await goalNoteRepo.open('g');
    expect(open).toHaveLength(GOAL_NOTE_MAX);
    expect(open.some((n) => n.text === 'Try thing 0')).toBe(false);
    expect((await goalNoteRepo.list('g')).filter((n) => n.outcome === 'dropped')).toHaveLength(2);
  });
});

describe('check-ins', () => {
  it('keeps mood and energy on the 1 to 5 scale and feelings in his words, tidied', async () => {
    const c = await checkinRepo.add({ date: '2026-11-29', mood: 9, energy: 0, feelings: ['Anxious', 'anxious ', 'TIRED', 'a', 'b', 'c', 'd', 'e'], note: '  Short night.  ', at: '2026-11-29T03:00:00.000Z' });
    expect(c.mood).toBe(5);
    expect(c.energy).toBe(1);
    expect(c.feelings).toEqual(['anxious', 'tired', 'a', 'b', 'c', 'd']);
    expect(c.note).toBe('Short night.');
    await expect(checkinRepo.add({ date: '2026-11-29', mood: Number.NaN })).rejects.toThrow();
    expect(cleanFeelings(undefined)).toEqual([]);
  });

  it('reads a day and a range oldest first', async () => {
    await checkinRepo.add({ date: '2026-11-28', mood: 2, at: '2026-11-28T15:00:00.000Z' });
    await checkinRepo.add({ date: '2026-11-29', mood: 4, at: '2026-11-29T15:00:00.000Z' });
    await checkinRepo.add({ date: '2026-11-29', mood: 3, at: '2026-11-29T04:00:00.000Z' });
    expect((await checkinRepo.forDay('2026-11-29')).map((c) => c.mood)).toEqual([3, 4]);
    expect((await checkinRepo.between('2026-11-28', '2026-11-29')).map((c) => c.mood)).toEqual([2, 3, 4]);
    expect((await checkinRepo.latest())?.mood).toBe(4);
  });
});

describe('calendar links', () => {
  it('keeps one link per key, updates it in place, and forgets old days', async () => {
    const a = await calendarLinkRepo.put({ key: 'plan:2026-11-29:b1', date: '2026-11-29', sent: 'h1', unsure: true });
    const b = await calendarLinkRepo.put({ key: 'plan:2026-11-29:b1', date: '2026-11-29', sent: 'h2', eventId: 'evt' });
    expect(b.id).toBe(a.id);
    expect(b.unsure).toBeUndefined();
    expect((await calendarLinkRepo.byKey('plan:2026-11-29:b1'))?.sent).toBe('h2');
    await calendarLinkRepo.put({ key: 'dated:old', date: '2026-11-01', sent: 'x' });
    expect(await calendarLinkRepo.clearBefore('2026-11-20')).toBe(1);
    expect((await calendarLinkRepo.onOrAfter('2026-11-20')).map((l) => l.key)).toEqual(['plan:2026-11-29:b1']);
  });
});
