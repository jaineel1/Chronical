import { describe, expect, it } from 'vitest';
import type { DatedItem, DayLog, Goal, Milestone, Routine, RoutineLog } from '@/data/types';
import { fromDayKey } from '@/lib/dates';
import { buildSoFar, newBests, pastWeekLabel, targetReachedOn, type SoFarInput } from './soFar';

const TODAY = '2026-11-26'; // Thursday
const iso = (key: string, hour = 12) => {
  const d = fromDayKey(key);
  d.setHours(hour);
  return d.toISOString();
};
const base = { createdAt: iso('2026-10-01'), updatedAt: iso('2026-10-01') };
let n = 0;

function input(over: Partial<SoFarInput> = {}): SoFarInput {
  return {
    today: TODAY,
    rollover: 4,
    startedAt: iso('2026-10-20'),
    dayLogs: [],
    routines: [],
    routineLogs: [],
    badges: [],
    achievements: [],
    trackers: [],
    dated: [],
    goals: [],
    milestones: [],
    pages: [],
    weeks: 8,
    ...over,
  };
}

const log = (date: string, over: Partial<DayLog> = {}): SoFarInput['dayLogs'][number] => ({ date, quests: [], sleepHours: 7, ...over });
const weeks = (v: ReturnType<typeof buildSoFar>) => v.chapters.flatMap((c) => c.weeks);

describe('buildSoFar: chapters and weeks', () => {
  it('without a fresh start: one chapter from Day 1, weeks newest first, Day 1 at the end', () => {
    const v = buildSoFar(input());
    expect(v.chapters).toHaveLength(1);
    expect(v.chapters[0]!.title).toBe('Chapter 1');
    expect(v.chapters[0]!.range).toBe('since Tue 20 Oct');
    const w = weeks(v);
    // Mon 19 Oct is the first Monday; 6 calendar weeks to Mon 23 Nov.
    expect(w.map((x) => x.label)).toEqual(['This week', 'Last week', 'Week of 9 Nov', 'Week of 2 Nov', 'Week of 26 Oct', 'Week of 19 Oct']);
    expect(w[0]!.from).toBe('2026-11-23');
    expect(w[0]!.to).toBe(TODAY);
    expect(w.at(-1)!.from).toBe('2026-10-20');
    expect(v.more).toBe(false);
    expect(v.begin).toBe('Day 1, Tue 20 Oct: the game began.');
  });

  it('with a fresh start: chapter 2 since it, chapter 1 before it, the week split between them', () => {
    const v = buildSoFar(input({ freshStartAt: iso('2026-11-25', 9) }));
    expect(v.chapters.map((c) => `${c.title}, ${c.range}`)).toEqual(['Chapter 2, since Wed 25 Nov', 'Chapter 1, 20 Oct to 24 Nov']);
    expect(v.chapters[0]!.weeks.map((w) => `${w.label} ${w.from} ${w.to}`)).toEqual(['This week 2026-11-25 2026-11-26']);
    expect(v.chapters[1]!.weeks[0]).toMatchObject({ label: 'This week', from: '2026-11-23', to: '2026-11-24' });
  });

  it('shows the requested number of weeks and says when there are earlier ones', () => {
    const v = buildSoFar(input({ startedAt: iso('2026-06-01'), weeks: 8 }));
    expect(weeks(v)).toHaveLength(8);
    expect(v.more).toBe(true);
    expect(v.begin).toBeUndefined();
    const all = buildSoFar(input({ startedAt: iso('2026-06-01'), weeks: 40 }));
    expect(all.more).toBe(false);
  });

  it('labels past weeks', () => {
    expect(pastWeekLabel('2026-11-23', TODAY)).toBe('This week');
    expect(pastWeekLabel('2026-11-16', TODAY)).toBe('Last week');
    expect(pastWeekLabel('2026-11-09', TODAY)).toBe('Week of 9 Nov');
  });
});

describe('buildSoFar: a week', () => {
  it('a week with nothing is one quiet line', () => {
    const w = weeks(buildSoFar(input()));
    expect(w[2]).toMatchObject({ summary: 'Nothing logged', quiet: true, events: [] });
  });

  it('counts days logged, routines done of due and promises kept', () => {
    const routine: Routine = { id: 'r1', ...base, name: 'Gym', pillar: 'BODY', subStat: 'Strength', weight: 2, days: [], upside: '', cost: '', streak: 0, shields: 1, archived: false, sortOrder: 0 };
    const rl = (date: string, done: boolean): RoutineLog => ({ id: `rl${++n}`, ...base, routineId: 'r1', date, done, shielded: false });
    const v = buildSoFar(
      input({
        routines: [routine],
        // Mon to Wed logged; today not yet done (it does not count as missed).
        routineLogs: [rl('2026-11-23', true), rl('2026-11-24', false), rl('2026-11-25', true)],
        dayLogs: [
          log('2026-11-23', { quests: [{ id: 'q1', text: 'Call', done: true, by: 'talk' }] }),
          log('2026-11-24', { quests: [{ id: 'q2', text: 'Run', done: false, by: 'talk' }, { id: 'q3', text: 'Letter quest', done: false }] }),
          log('2026-11-25'),
          // Today: an empty row made on first touch, and a promise not yet kept.
          { date: TODAY, quests: [{ id: 'q4', text: 'Read', done: false, by: 'talk' }] },
        ],
      }),
    );
    expect(weeks(v)[0]!.summary).toBe('3 of 4 days logged, 2 of 3 routines done, 1 of 2 promises kept');
  });

  it('lists events newest first: stages, goals, done exams and deadlines, pages, badges, achievements', () => {
    const g: Goal = { id: 'g1', ...base, pillar: 'WORK', title: 'Invoicing module', why: '', status: 'active' };
    const closed: Goal = { id: 'g2', ...base, updatedAt: iso('2026-11-21'), pillar: 'MIND', title: 'Twelve books', why: '', status: 'done' };
    const stage = (title: string, done: string): Milestone => ({ id: `m${++n}`, ...base, goalId: 'g1', title, from: '2026-11-01', dueDate: '2026-11-20', doneAt: iso(done) });
    const item = (text: string, kind: DatedItem['kind'], done: string): DatedItem => ({ id: `i${++n}`, ...base, text, kind, date: done, doneAt: iso(done, 18) });
    const v = buildSoFar(
      input({
        goals: [g, closed],
        milestones: [stage('PDF generation', '2026-11-22'), stage('Data model', '2026-11-17'), { id: 'mx', ...base, goalId: 'g1', title: 'Not a stage', doneAt: iso('2026-11-22') }],
        dated: [item('Booking page', 'deadline', '2026-11-20'), item('Phone bill', 'bill', '2026-11-20')],
        pages: [{ id: 'p1', title: 'Training program', summary: 'Six-day split.', createdAt: iso('2026-11-18') }],
        badges: [{ id: 'nights7', name: 'Seven nights', rule: 'Close 7 nights', sprite: 'moon', earned: true, earnedOn: '2026-11-19', current: 7, target: 7, progress: '' }],
        achievements: [{ id: 'a1', date: '2026-11-19', text: 'Long run 22 km', skill: 'Running' }],
      }),
    );
    const last = weeks(v)[1]!;
    expect(last.events.map((e) => e.main)).toEqual([
      'Stage closed: PDF generation',
      'Goal closed: Twelve books',
      'Done: Booking page',
      'Unlocked: Seven nights',
      'Long run 22 km',
      'Wrote: Training program',
      'Stage closed: Data model',
    ]);
    expect(last.events[0]!.quiet).toBe('Sun 22 Nov, Invoicing module');
    expect(last.events[0]!.to).toBe('/edit/goals/g1');
    expect(last.events.find((e) => e.main.startsWith('Wrote'))!.to).toBe('/notebook/p1');
    expect(last.quiet).toBe(false);
  });

  it('keeps at most two lessons a week, the newest', () => {
    const v = buildSoFar(
      input({
        dayLogs: ['2026-11-16', '2026-11-17', '2026-11-18'].map((d, i) => log(d, { lessonMd: `Lesson ${i}` })),
      }),
    );
    const l = weeks(v)[1]!.events.filter((e) => e.lesson);
    expect(l.map((e) => e.main)).toEqual(['Lesson 2', 'Lesson 1']);
  });
});

describe('buildSoFar: trackers', () => {
  it('puts several trackers\' bests in one week on one node', () => {
    const t = (id: string, name: string, values: [string, number][]) => ({ tracker: { id, name, unit: 'kg', better: 'up' as const }, days: values.map(([date, value]) => ({ date, value })) });
    const v = buildSoFar(
      input({
        trackers: [
          t('a', 'Bench', [['2026-11-10', 60], ['2026-11-17', 62]]),
          t('b', 'Squat', [['2026-11-10', 70], ['2026-11-20', 72.5]]),
        ],
      }),
    );
    const ev = weeks(v)[1]!.events;
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ main: 'New bests: Squat 72.5 kg and Bench 62 kg', quiet: '2 trackers, the last on Fri 20 Nov', to: '/trackers' });
  });

  it('finds new bests in both directions', () => {
    const days = [
      { date: '2026-11-01', value: 30 },
      { date: '2026-11-05', value: 29 },
      { date: '2026-11-09', value: 31 },
      { date: '2026-11-12', value: 28 },
    ];
    expect(newBests(days, 'down').map((b) => b.date)).toEqual(['2026-11-05', '2026-11-12']);
    expect(newBests(days, 'up')).toEqual([{ date: '2026-11-09', value: 31, was: 30 }]);
  });

  it('finds the day a target was reached, also for a sum tracker', () => {
    const days = [
      { date: '2026-11-01', value: 60 },
      { date: '2026-11-05', value: 70 },
      { date: '2026-11-09', value: 80 },
    ];
    expect(targetReachedOn(days, { better: 'up', target: 70 })).toBe('2026-11-05');
    expect(targetReachedOn(days, { better: 'down', target: 50 })).toBeUndefined();
    expect(targetReachedOn(days, { sum: true, target: 150, targetFrom: '2026-11-02' })).toBe('2026-11-09');
  });

  it('shows one best per tracker a week (the last) and the target reached', () => {
    const v = buildSoFar(
      input({
        trackers: [
          {
            tracker: { id: 't1', name: '5 km run', unit: 'min', better: 'down', target: 27 },
            days: [
              { date: '2026-11-10', value: 29.4 },
              { date: '2026-11-17', value: 28.8 },
              { date: '2026-11-19', value: 26.9 },
            ],
          },
        ],
      }),
    );
    const w = weeks(v)[1]!;
    expect(w.events.map((e) => `${e.main} | ${e.quiet}`)).toEqual(['New best: 5 km run 26.9 min | Thu 19 Nov, was 28.8 min', 'Target reached: 5 km run 27 min | Thu 19 Nov']);
  });
});
