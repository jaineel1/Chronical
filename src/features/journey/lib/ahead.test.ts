import { describe, expect, it } from 'vitest';
import type { DatedItem, Goal, Milestone } from '@/data/types';
import { addDays } from '@/lib/dates';
import { buildAhead, UNDATED_MAX, type AheadInput, type AheadRow } from './ahead';

const TODAY = '2026-11-26'; // a Thursday
const d = (n: number) => addDays(TODAY, n);
const base = { createdAt: '2026-10-01T10:00:00.000Z', updatedAt: '2026-10-01T10:00:00.000Z' };

let n = 0;
const goal = (g: Partial<Goal> & { title: string }): Goal => ({ id: `g${++n}`, ...base, pillar: 'WORK', why: '', status: 'active', ...g });
const ms = (m: Partial<Milestone> & { goalId: string; title: string }): Milestone => ({ id: `m${++n}`, ...base, ...m });
const item = (i: Partial<DatedItem> & { text: string; date: string }): DatedItem => ({ id: `i${++n}`, ...base, kind: 'other', ...i });

function input(over: Partial<AheadInput> = {}): AheadInput {
  return { today: TODAY, goals: [], milestones: [], dated: [], promises: [], trackers: [], ...over };
}

const days = (rows: AheadRow[]) => rows.filter((r): r is Extract<AheadRow, { kind: 'day' }> => r.kind === 'day');

describe('buildAhead: today', () => {
  it('names today and what is owed and late', () => {
    const v = buildAhead(
      input({
        dated: [item({ text: 'Call the clinic', date: TODAY }), item({ text: 'Send references', date: d(-2) }), item({ text: 'Done one', date: TODAY, doneAt: '2026-11-26T08:00:00Z' })],
        promises: [{ text: 'Run 5 km', done: false }, { text: 'Kept', done: true }],
      }),
    );
    expect(v.today.label).toBe('Today, Thu 26 Nov');
    expect(v.today.owed).toBe('Due today: Call the clinic and 1 promise');
    expect(v.today.late).toBe('1 late: Send references');
  });

  it('says nothing is due and offers the empty invitation when nothing is ahead', () => {
    const v = buildAhead(input());
    expect(v.today.owed).toBe('Nothing due today');
    expect(v.today.late).toBeUndefined();
    expect(v.empty).toBe(true);
    expect(v.next).toBeUndefined();
  });
});

describe('buildAhead: stages', () => {
  it('shows a running stage with its day, length and days left, and tints the line to its end', () => {
    const g = goal({ title: 'Invoicing module', pillar: 'WORK', tracker: 'Tasks shipped' });
    const v = buildAhead(
      input({
        goals: [g],
        milestones: [
          ms({ goalId: g.id, title: 'Data model', from: d(-21), dueDate: d(-10), doneAt: '2026-11-17T10:00:00Z' }),
          ms({ goalId: g.id, title: 'PDF generation', from: d(-9), dueDate: d(-4), doneAt: '2026-11-22T10:00:00Z' }),
          ms({ goalId: g.id, title: 'Send and track', from: d(-3), dueDate: d(5), focus: 'Send from the app.' }),
        ],
        dated: [item({ text: 'Exam', kind: 'exam', date: d(12) }), item({ text: 'Bill', date: d(2) })],
        trackers: [{ tracker: { id: 't1', name: 'Tasks shipped', unit: 'tasks', target: 10 }, pace: { kind: 'open', now: 6, target: 10, left: 4 } }],
      }),
    );
    expect(v.running).toHaveLength(1);
    const r = v.running[0]!;
    expect(r.title).toBe('Stage 3 of 3: Send and track');
    expect(r.progress).toBe('day 4 of 9, 5 days left');
    expect(r.focus).toBe('Send from the app.');
    expect(r.trackerId).toBe('t1');
    expect(r.pace).toBe('+4 to 10 tasks');
    const ds = days(v.rows);
    expect(ds.map((x) => x.date)).toEqual([d(2), d(5), d(12)]);
    expect(ds[1]!.entries[0]!.main).toBe('Stage 3 ends: Send and track');
    expect(ds.map((x) => x.tint)).toEqual(['WORK', 'WORK', undefined]);
    // Closed stages leave nothing ahead.
    expect(v.rows.some((x) => x.kind === 'day' && x.entries.some((e) => e.main.includes('PDF')))).toBe(false);
  });

  it('says a stage past its end and not closed is late, and does not tint', () => {
    const g = goal({ title: 'Thesis' });
    const v = buildAhead(input({ goals: [g], milestones: [ms({ goalId: g.id, title: 'Draft', from: d(-10), dueDate: d(-2) })] }));
    expect(v.running[0]!.progress).toBe('ended 2 days ago, not closed');
    expect(v.running[0]!.overdue).toBe(2);
    expect(v.rows).toEqual([]);
  });

  it('between stages: nothing runs, the next stage begins on the path', () => {
    const g = goal({ title: 'OS exam prep', pillar: 'MIND' });
    const v = buildAhead(
      input({
        goals: [g],
        milestones: [
          ms({ goalId: g.id, title: 'Units 1 to 3', from: d(-10), dueDate: d(-1), doneAt: '2026-11-25T10:00:00Z' }),
          ms({ goalId: g.id, title: 'Past papers', from: d(3), dueDate: d(9) }),
        ],
      }),
    );
    expect(v.running).toEqual([]);
    const ds = days(v.rows);
    expect(ds[0]!.entries[0]!.main).toBe('Stage 2 begins: Past papers');
    expect(ds[1]!.entries[0]!.main).toBe('Stage 2 ends: Past papers');
    expect(ds.every((x) => x.tint === undefined)).toBe(true);
    expect(v.next).toEqual({ main: 'Stage 2 begins: Past papers', when: 'in 3 days' });
  });

  it('leaves paused programs out', () => {
    const g = goal({ title: 'Paused', status: 'paused' });
    const v = buildAhead(input({ goals: [g], milestones: [ms({ goalId: g.id, title: 'S', from: d(-1), dueDate: d(3) })] }));
    expect(v.running).toEqual([]);
    expect(v.rows).toEqual([]);
  });
});

describe('buildAhead: checkpoints', () => {
  it('merges things on the same day into one node, in a stable order', () => {
    const g = goal({ title: 'Invoicing module', targetDate: d(5) });
    const v = buildAhead(
      input({
        goals: [g],
        milestones: [ms({ goalId: g.id, title: 'Send and track', from: d(-3), dueDate: d(5) })],
        dated: [item({ text: 'Booking page', kind: 'deadline', date: d(5), hoursLeft: 6 })],
      }),
    );
    const ds = days(v.rows);
    expect(ds).toHaveLength(1);
    expect(ds[0]!.entries.map((e) => e.main)).toEqual(['Booking page', 'Stage 1 ends: Send and track', 'Goal: Invoicing module']);
    expect(ds[0]!.entries[0]!.quiet).toBe('deadline, 6 h left');
    expect(ds[0]!.label).toBe('Tue 1 Dec');
    expect(ds[0]!.when).toBe('in 5 days');
  });

  it('labels a month when it changes, with the year when it is not this one', () => {
    const v = buildAhead(
      input({
        dated: [item({ text: 'A', date: '2026-11-29' }), item({ text: 'B', date: '2026-12-03' }), item({ text: 'C', date: '2026-12-20' }), item({ text: 'D', date: '2027-03-02' })],
      }),
    );
    expect(v.rows.map((r) => (r.kind === 'month' ? r.label : r.date))).toEqual(['2026-11-29', 'December', '2026-12-03', '2026-12-20', 'March 2027', '2027-03-02']);
  });

  it('lists dated milestones, goal targets and tracker targets with a date, not past or reached ones', () => {
    const g = goal({ title: 'Clear skin', pillar: 'SKIN', targetDate: d(74) });
    const v = buildAhead(
      input({
        goals: [g],
        milestones: [ms({ goalId: g.id, title: 'Dermatologist follow-up', dueDate: d(20) }), ms({ goalId: g.id, title: 'Old', dueDate: d(-3) }), ms({ goalId: g.id, title: 'Done', dueDate: d(4), doneAt: 'x' })],
        trackers: [
          { tracker: { id: 't1', name: 'Weight', unit: 'kg', target: 68, targetDate: d(30) }, pace: { kind: 'due', now: 72, basis: 'avg7', target: 68, date: d(30), daysLeft: 30, left: -4, need: -0.93, got: -0.5, onPace: false } },
          { tracker: { id: 't2', name: 'Bench', unit: 'kg', target: 80, targetDate: d(10) }, pace: { kind: 'reached', now: 81, target: 80 } },
          { tracker: { id: 't3', name: 'Squat', unit: 'kg', target: 90 }, pace: { kind: 'open', now: 70, target: 90, left: 20 } },
        ],
      }),
    );
    const mains = days(v.rows).flatMap((x) => x.entries.map((e) => `${e.main} | ${e.quiet ?? ''} | ${e.to ?? ''}`));
    expect(mains).toEqual([
      `Dermatologist follow-up | Clear skin | /edit/goals/${g.id}`,
      'Weight 68 kg | Behind: needs -0.93 a week | /trackers/t1',
      `Goal: Clear skin |  | /edit/goals/${g.id}`,
    ]);
  });
});

describe('buildAhead: no date yet', () => {
  it('lists at most five active goals with no date and no stages', () => {
    const goals = Array.from({ length: 7 }, (_, i) => goal({ title: `G${i}` }));
    const staged = goal({ title: 'Program' });
    const dated = goal({ title: 'Dated', targetDate: d(10) });
    const v = buildAhead(input({ goals: [...goals, staged, dated], milestones: [ms({ goalId: staged.id, title: 'S', from: d(1), dueDate: d(4) })] }));
    expect(v.undated).toHaveLength(UNDATED_MAX);
    expect(v.undated.map((u) => u.title)).toEqual(['G0', 'G1', 'G2', 'G3', 'G4']);
    expect(v.empty).toBe(false);
  });
});
