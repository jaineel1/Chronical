import { describe, expect, it } from 'vitest';
import { buildTimeline, nowAndNext } from './schedule';

const base = { id: 'x', createdAt: '', updatedAt: '' };
const DAY = '2026-11-26';

describe('timed dated items on the timeline', () => {
  const dated = [
    { ...base, id: 'a', text: 'OS mid-sem', date: DAY, time: '09:30', kind: 'exam' as const },
    { ...base, id: 'b', text: 'No time', date: DAY, kind: 'bill' as const },
    { ...base, id: 'c', text: 'Other day', date: '2026-11-27', time: '10:00', kind: 'event' as const },
    { ...base, id: 'd', text: 'Done one', date: DAY, time: '11:00', kind: 'event' as const, doneAt: 'x' },
    { ...base, id: 'e', text: 'Late night', date: DAY, time: '23:30', kind: 'event' as const },
  ];

  it('adds an open timed item of that day as a fixed hour, and nothing else', () => {
    const t = buildTimeline({ date: DAY, weekday: 4, entries: [], routines: [], dated });
    expect(t.map((b) => `${b.id} ${b.start}-${b.end} ${b.kind} ${b.sub}`)).toEqual(['dated:a 09:30-10:30 dated Exam', 'dated:e 23:30-24:00 dated Event']);
  });

  it('wins over a plan block at the same time, like a class', () => {
    const plan = [{ id: 'p', start: '09:00', end: '11:00', text: 'Revise' }];
    const t = buildTimeline({ date: DAY, weekday: 4, entries: [], routines: [], plan, dated });
    expect(nowAndNext(t, 9 * 60 + 45).now?.id).toBe('dated:a');
  });

  it('leaves the timeline as before when no list is given', () => {
    expect(buildTimeline({ date: DAY, weekday: 4, entries: [], routines: [] })).toEqual([]);
  });
});
