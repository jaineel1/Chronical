import { describe, expect, it } from 'vitest';
import type { PlanBlock, TimetableEntry } from '@/data/types';
import { addDays, weekdayOf } from '@/lib/dates';
import { capacity, capacityBlock } from './capacity';
import { makeLog, makeRoutine } from './testkit';

const TODAY = '2026-11-26'; // a Thursday

function block(start: string, end: string, done = false): PlanBlock {
  return { id: `${start}-${end}`, start, end, text: 'Work', done };
}

/** A lecture every weekday the date falls on. */
function classOn(day: number): TimetableEntry {
  return { id: `c${day}`, day, start: '10:00', end: '12:00', title: 'OS', kind: 'class', createdAt: '', updatedAt: '' };
}

describe('capacity', () => {
  it('sets planned hours against hours ticked done, for days with classes and free days', () => {
    const classDay = addDays(TODAY, -1); // Wednesday
    const freeDay = addDays(TODAY, -2); // Tuesday
    const c = capacity({
      today: TODAY,
      logs: [
        { date: classDay, plan: [block('09:00', '11:00', true), block('14:00', '17:00')] },
        { date: freeDay, plan: [block('07:00', '08:00', true), block('20:00', '22:00', true)] },
        // Today is still going: not counted.
        { date: TODAY, plan: [block('09:00', '18:00')] },
      ],
      routines: [],
      routineLogs: [],
      entries: [classOn(weekdayOf(classDay))],
    });
    expect(c.classDays).toEqual({ days: 1, plannedHours: 5, doneHours: 2 });
    expect(c.freeDays).toEqual({ days: 1, plannedHours: 3, doneHours: 3 });
    expect(c.blocks).toBe(4);
  });

  it('counts the done rate by band, with blocks after midnight in the late band', () => {
    const d = addDays(TODAY, -3);
    const c = capacity({
      today: TODAY,
      logs: [{ date: d, plan: [block('06:00', '07:00', true), block('09:00', '10:00'), block('13:00', '14:00', true), block('18:00', '19:00'), block('01:00', '02:00', true)] }],
      routines: [],
      routineLogs: [],
      entries: [],
    });
    const by = Object.fromEntries(c.bands.map((b) => [b.id, [b.done, b.total]]));
    expect(by).toEqual({ early: [1, 1], morning: [0, 1], afternoon: [1, 1], evening: [0, 1], late: [1, 1] });
  });

  it('counts windowed routines, archived ones too, on the days they were in the game', () => {
    const live = makeRoutine({ id: 'run', window: '06:00-07:00', createdAt: `${addDays(TODAY, -10)}T12:00:00.000Z` });
    const old = makeRoutine({ id: 'read', window: '22:00-23:00', archived: true, archivedAt: `${addDays(TODAY, -5)}T12:00:00.000Z` });
    const noWindow = makeRoutine({ id: 'gym' });
    const logs = [makeLog('run', addDays(TODAY, -2), true), makeLog('read', addDays(TODAY, -8), true), makeLog('gym', addDays(TODAY, -1), true)];
    const c = capacity({ today: TODAY, logs: [], routines: [live, old, noWindow], routineLogs: logs, entries: [] });
    const early = c.bands.find((b) => b.id === 'early')!;
    const late = c.bands.find((b) => b.id === 'late')!;
    // Created 10 days ago, counted for the 10 days before today.
    expect([early.done, early.total]).toEqual([1, 10]);
    // In the game from the start of the window until it was archived 5 days ago: 23 days.
    expect([late.done, late.total]).toEqual([1, 23]);
    expect(c.evidence).toBe(33);
  });
});

describe('capacityBlock', () => {
  it('is absent under 10 pieces of evidence', () => {
    const d = addDays(TODAY, -1);
    const c = capacity({ today: TODAY, logs: [{ date: d, plan: Array.from({ length: 9 }, (_, i) => block(`${10 + i}:00`, `${10 + i}:30`)) }], routines: [], routineLogs: [], entries: [] });
    expect(capacityBlock(c)).toBeUndefined();
  });

  it('says the numbers, the best band and the bands under one in four, in at most 600 characters', () => {
    const logs = Array.from({ length: 6 }, (_, i) => ({
      date: addDays(TODAY, -(i + 1)),
      plan: [block('09:00', '11:00', true), block('22:00', '23:00', i === 0)],
    }));
    const md = capacityBlock(capacity({ today: TODAY, logs, routines: [], routineLogs: [], entries: [] }))!;
    expect(md.startsWith('## What actually gets done')).toBe(true);
    expect(md).toContain('Free days: 3 h planned a day, 2.2 h ticked done (6 days with a plan).');
    expect(md).toContain('8 to 12 6 of 6, after 21 1 of 6');
    expect(md).toContain('Best record: 8 to 12.');
    expect(md).toContain('Under one in four: after 21.');
    expect(md).toContain('not ticked, not missed');
    expect(md.length).toBeLessThanOrEqual(600);
  });
});
