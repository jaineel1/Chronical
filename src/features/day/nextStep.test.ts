import { describe, expect, it } from 'vitest';
import type { DatedItem } from '@/data/types';
import { buildTimeline } from '@/lib/schedule/schedule';
import { nextUp, planAction, untilText } from './nextStep';

const TODAY = '2026-11-29'; // a Sunday

function item(over: Partial<DatedItem> & { id: string; text: string; date: string }): DatedItem {
  return { kind: 'other', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', ...over };
}

function plan(blocks: [string, string, string][], date = TODAY) {
  return buildTimeline({ date, weekday: 0, entries: [], routines: [], plan: blocks.map(([start, end, text], i) => ({ id: `p${i}`, start, end, text })) });
}

const at = (h: number, m = 0) => h * 60 + m;

describe('untilText', () => {
  it('says minutes, hours with minutes, then days', () => {
    expect(untilText(0)).toBe('in 0 m');
    expect(untilText(40)).toBe('in 40 m');
    expect(untilText(130)).toBe('in 2 h 10 m');
    expect(untilText(120)).toBe('in 2 h');
    expect(untilText(9 * 60 + 10)).toBe('in 9 h 10 m');
    expect(untilText(24 * 60)).toBe('in 1 day');
    expect(untilText(3 * 24 * 60 + 200)).toBe('in 3 days');
  });
});

describe('nextUp', () => {
  it('today: the next timed block, with when and how long', () => {
    const timeline = plan([['09:00', '10:00', 'Lab'], ['18:00', '19:00', 'Gym']]);
    expect(nextUp({ date: TODAY, today: TODAY, minute: at(15, 50), timeline, dated: [] })).toEqual({ title: 'Gym', when: 'Today 18:00 · in 2 h 10 m' });
  });

  it('skips a block that has started and a break', () => {
    const timeline = buildTimeline({
      date: TODAY,
      weekday: 0,
      entries: [
        { id: 'a', day: 0, start: '10:00', end: '11:00', title: 'Class', kind: 'class' },
        { id: 'b', day: 0, start: '11:00', end: '12:00', title: 'Lunch', kind: 'break' },
        { id: 'c', day: 0, start: '12:00', end: '13:00', title: 'Lab', kind: 'lab' },
      ] as never,
      routines: [],
    });
    expect(nextUp({ date: TODAY, today: TODAY, minute: at(10, 30), timeline, dated: [] })?.title).toBe('Lab');
  });

  it('with no block left today, the next dated item: tomorrow with a time (00:50 is still the game day before)', () => {
    const dated = [item({ id: 'x', text: 'Exam', date: '2026-11-30', time: '10:00' }), item({ id: 'y', text: 'Later thing', date: '2026-12-20' })];
    expect(nextUp({ date: TODAY, today: TODAY, minute: 1440 + 50, timeline: [], dated })).toEqual({ title: 'Exam', when: 'Tomorrow 10:00 · in 9 h 10 m' });
  });

  it('a dated item with no time says only when', () => {
    const dated = [item({ id: 'x', text: 'Exams end', date: '2026-12-03' })];
    expect(nextUp({ date: TODAY, today: TODAY, minute: at(12), timeline: [], dated })).toEqual({ title: 'Exams end', when: 'Thu' });
  });

  it('leaves out done and dropped items, and nothing is nothing', () => {
    const dated = [item({ id: 'x', text: 'Done', date: '2026-11-30', doneAt: '2026-11-29T00:00:00.000Z' }), item({ id: 'y', text: 'Dropped', date: '2026-11-30', droppedAt: '2026-11-29T00:00:00.000Z' })];
    expect(nextUp({ date: TODAY, today: TODAY, minute: at(12), timeline: [], dated })).toBeUndefined();
  });

  it('after midnight but before the rollover, tomorrow is still tomorrow by the game clock', () => {
    const dated = [item({ id: 'x', text: 'Exam', date: '2026-11-30', time: '10:00' })];
    // 01:10 on the real clock is minute 1510 of the game day.
    expect(nextUp({ date: TODAY, today: TODAY, minute: 1440 + 70, timeline: [], dated })?.when).toBe('Tomorrow 10:00 · in 8 h 50 m');
  });

  it('a day ahead: the first thing on that day', () => {
    const date = '2026-12-01';
    const timeline = plan([['14:00', '15:00', 'Review'], ['08:30', '09:00', 'Standup']], date);
    expect(nextUp({ date, today: TODAY, minute: at(12), timeline, dated: [] })).toEqual({ title: 'Standup', when: 'Tue 1 Dec 08:30 · in 1 day' });
  });

  it('a day ahead with no blocks falls back to that day\'s own dated item', () => {
    const date = '2026-12-01';
    const dated = [item({ id: 'x', text: 'Dentist', date }), item({ id: 'y', text: 'Elsewhere', date: '2026-12-02' })];
    expect(nextUp({ date, today: TODAY, minute: at(12), timeline: [], dated })?.title).toBe('Dentist');
  });
});

describe('planAction', () => {
  const timeline = plan([['09:00', '10:00', 'Lab'], ['18:00', '19:00', 'Gym']]);
  it('plans the day while the day is on', () => {
    expect(planAction({ date: TODAY, today: TODAY, minute: at(10), timeline })).toEqual({ label: 'Plan the day with Claude', line: 'Plan my day.' });
    expect(planAction({ date: TODAY, today: TODAY, minute: at(10), timeline: [] })).toEqual({ label: 'Plan the day with Claude', line: 'Plan my day.' });
  });
  it('plans tomorrow after 20:00', () => {
    expect(planAction({ date: TODAY, today: TODAY, minute: at(20), timeline })).toEqual({ label: 'Plan tomorrow with Claude', line: 'Plan my tomorrow.' });
    expect(planAction({ date: TODAY, today: TODAY, minute: at(19, 59), timeline: plan([['09:00', '10:00', 'Lab'], ['19:30', '20:30', 'Gym']]) }).label).toBe('Plan the day with Claude');
  });
  it('plans tomorrow when today\'s blocks are over', () => {
    expect(planAction({ date: TODAY, today: TODAY, minute: at(19, 5), timeline })).toEqual({ label: 'Plan tomorrow with Claude', line: 'Plan my tomorrow.' });
  });
  it('names a day ahead', () => {
    expect(planAction({ date: '2026-12-02', today: TODAY, minute: at(10), timeline: [] })).toEqual({ label: 'Plan this day with Claude', line: 'Plan Wednesday, 2 December.' });
  });
});
