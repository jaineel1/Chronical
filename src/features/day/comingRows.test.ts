import { describe, expect, it } from 'vitest';
import type { DatedItem } from '@/data/types';
import type { TileQuest } from '@/features/upcoming/queries';
import { comingUp } from './comingRows';

const TODAY = '2026-11-29'; // a Sunday
let n = 0;
function item(text: string, date: string, over: Partial<DatedItem> = {}): DatedItem {
  n += 1;
  return { id: `i${n}`, text, date, kind: 'other', createdAt: `2026-11-01T00:00:${String(n).padStart(2, '0')}.000Z`, updatedAt: '2026-11-01T00:00:00.000Z', ...over };
}
const quest = (text: string, over: Partial<TileQuest> = {}): TileQuest => ({ date: TODAY, id: `q-${text}`, text, done: false, label: 'promised', ...over });

describe('comingUp', () => {
  it('groups in order Late, Today, Tomorrow, This week, Later, each only when it has rows', () => {
    const groups = comingUp(
      [
        item('Ask for a raise', '2027-01-31'),
        item('Palitana trip', '2026-12-05'),
        item('Exam', '2026-11-30', { time: '10:00' }),
        item('Anniversary', '2026-12-03'),
        item('Send invoice', '2026-11-27'),
        item('Call mum', TODAY),
      ],
      [],
      TODAY,
    );
    expect(groups.map((g) => g.title)).toEqual(['Late', 'Today', 'Tomorrow', 'This week', 'Later']);
    expect(groups.map((g) => g.rows.map((r) => r.text))).toEqual([['Send invoice'], ['Call mum'], ['Exam'], ['Anniversary', 'Palitana trip'], ['Ask for a raise']]);
    expect(comingUp([item('Call mum', TODAY)], [], TODAY).map((g) => g.id)).toEqual(['today']);
    expect(comingUp([], [], TODAY)).toEqual([]);
  });

  it('writes the pill: time for a timed item, weekday this week, in N days later, how late for late', () => {
    const rows = comingUp(
      [item('Exam', '2026-11-30', { time: '10:00' }), item('Anniversary', '2026-12-03'), item('Lab report', '2026-12-04', { time: '09:30' }), item('Raise', '2027-01-31'), item('Invoice', '2026-11-27')],
      [],
      TODAY,
    ).flatMap((g) => g.rows);
    const by = Object.fromEntries(rows.map((r) => [r.text, r]));
    expect(by['Exam']).toMatchObject({ pill: '10:00', tone: 'time' });
    expect(by['Anniversary']).toMatchObject({ pill: 'Thu', tone: 'plain' });
    expect(by['Lab report']).toMatchObject({ pill: 'Fri 09:30', tone: 'time' });
    expect(by['Raise']).toMatchObject({ pill: 'in 63 days', tone: 'plain' });
    expect(by['Invoice']).toMatchObject({ pill: '2 days late', tone: 'late' });
  });

  it('puts promises and quests with their day: late ones late, today\'s under Today', () => {
    const groups = comingUp([item('Call mum', TODAY, { time: '18:00' })], [quest('Send the draft', { late: true, date: '2026-11-27' }), quest('Walk 5k', { label: 'quest' })], TODAY);
    expect(groups.map((g) => [g.id, g.rows.map((r) => `${r.text}: ${r.pill}`)])).toEqual([
      ['late', ['Send the draft: 2 days late']],
      ['today', ['Call mum: 18:00', 'Walk 5k: quest']],
    ]);
    expect(groups[0]?.rows[0]).toMatchObject({ tone: 'late', ref: { kind: 'quest', date: '2026-11-27', id: 'q-Send the draft' } });
  });

  it('keeps an item ticked today in its place, shown done', () => {
    const rows = comingUp([item('Gym bag', TODAY, { doneAt: '2026-11-29T08:00:00.000Z' })], [], TODAY).flatMap((g) => g.rows);
    expect(rows[0]).toMatchObject({ done: true, ref: { kind: 'dated' } });
  });

  it('shows at most eight rows in all, cutting the furthest first', () => {
    const items = [
      ...Array.from({ length: 3 }, (_, i) => item(`late ${i}`, '2026-11-25')),
      ...Array.from({ length: 3 }, (_, i) => item(`today ${i}`, TODAY)),
      ...Array.from({ length: 4 }, (_, i) => item(`later ${i}`, '2027-02-01')),
    ];
    const groups = comingUp(items, [], TODAY);
    expect(groups.flatMap((g) => g.rows)).toHaveLength(8);
    expect(groups.map((g) => [g.id, g.rows.length])).toEqual([['late', 3], ['today', 3], ['later', 2]]);
  });
});
