import { describe, expect, it } from 'vitest';
import type { DatedItem, Person, Routine, RoutineLog, StudySubject, Todo } from '@/data/types';
import { addDays, weekKey, weekdayOf } from '@/lib/dates';
import type { TimelineBlock } from '@/lib/schedule/schedule';
import { BRIEF_LINES, briefDigestLines, briefSentences, briefText, buildBrief, daysLeftWords, usualGap, type BriefInput } from './build';

const TODAY = '2026-11-30';
const Y = addDays(TODAY, -1);
const AT = '2026-10-01T08:00:00.000Z';
const base = { createdAt: AT, updatedAt: AT };

function routine(id: string, over: Partial<Routine> = {}): Routine {
  return { id, ...base, name: id, pillar: 'BODY', subStat: 'Strength', weight: 2, days: [], upside: '', cost: '', streak: 0, shields: 1, archived: false, sortOrder: 0, ...over };
}
function rlog(routineId: string, date: string, done = true, shielded = false): RoutineLog {
  return { id: `${routineId}-${date}`, ...base, routineId, date, done, shielded };
}
function dated(id: string, date: string, over: Partial<DatedItem> = {}): DatedItem {
  return { id, ...base, text: id, kind: 'deadline', date, ...over };
}
function block(id: string, title: string, start: string, end: string, kind: TimelineBlock['kind'] = 'class', extra: Partial<TimelineBlock> = {}): TimelineBlock {
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  return { id, kind, title, start, end, startMin: m(start), endMin: m(end), sub: '', ...extra };
}
function person(id: string, over: Partial<Person> = {}): Person {
  return { id, ...base, name: id, circle: 'close', closeness: 3, wantCloser: false, contactEveryDays: 7, ...over };
}

function input(over: Partial<BriefInput> = {}): BriefInput {
  return { today: TODAY, minute: 8 * 60, rolloverHour: 4, money: true, timeline: [], routines: [], routineLogs: [], dated: [], logs: [], todos: [], subjects: [], meals: [], checkins: [], people: [], ...over };
}

const ids = (i: BriefInput) => buildBrief(i).map((s) => s.id);
const sec = (i: BriefInput, id: string) => buildBrief(i).find((s) => s.id === id);

describe('buildBrief', () => {
  it('drops every empty section', () => {
    expect(buildBrief(input())).toEqual([]);
    expect(briefText([])).toMatch(/^Nothing to brief/);
  });

  it('today: blocks still to come in clock order, then routines not done; ended and done blocks left out', () => {
    const s = sec(
      input({
        minute: 10 * 60,
        timeline: [block('a', 'Maths', '08:00', '09:00'), block('b', 'OS lecture', '11:15', '12:15'), block('c', 'Ship invoice', '14:00', '15:00', 'plan', { done: true }), block('d', 'Gym', '18:00', '19:00', 'routine'), block('e', 'Lunch', '12:15', '13:00', 'break'), block('f', 'Client call', '16:00', '16:30', 'plan')],
        routines: [routine('gym', { name: 'Gym', window: '18:00-19:00' }), routine('read', { name: 'Read 20 pages' }), routine('skin', { name: 'Skincare', days: [(weekdayOf(TODAY) + 1) % 7] }), routine('run', { name: 'Run' })],
        routineLogs: [rlog('run', TODAY)],
      }),
      'today',
    )!;
    expect(s.lines.map((l) => l.text)).toEqual(['OS lecture', 'Client call', 'Gym', 'Read 20 pages']);
    expect(s.lines[0]).toMatchObject({ pill: '11:15-12:15', tone: 'time' });
    expect(s.lines[2]).toMatchObject({ pill: '18:00', tick: { kind: 'routine', id: 'gym', date: TODAY } });
  });

  it('caps a section at five lines and counts the rest', () => {
    const routines = Array.from({ length: 8 }, (_, n) => routine(`r${n}`, { sortOrder: n }));
    const s = sec(input({ routines }), 'today')!;
    expect(s.lines).toHaveLength(BRIEF_LINES);
    expect(s.more).toBe(3);
    expect(briefText([s])).toContain('- and 3 more');
  });

  it('late and due today: dated, to-dos and promises, oldest late first, then today by time', () => {
    const todos: Todo[] = [
      { id: 't1', ...base, text: 'Pay hostel fee', due: addDays(TODAY, -1) },
      { id: 't2', ...base, text: 'Buy oats', due: TODAY },
      { id: 't3', ...base, text: 'Later thing', due: addDays(TODAY, 2) },
      { id: 't4', ...base, text: 'Done one', due: addDays(TODAY, -3), doneAt: AT },
      { id: 't5', ...base, text: 'No date' },
    ];
    const s = sec(
      input({
        dated: [dated('Cafe refs', addDays(TODAY, -2)), dated('Dentist', TODAY, { time: '16:30', kind: 'event' }), dated('Old done', addDays(TODAY, -5), { doneAt: AT })],
        todos,
        logs: [{ date: addDays(TODAY, -3), quests: [{ id: 'q1', text: 'Email mentor', done: false, by: 'talk' }, { id: 'q2', text: 'Letter quest', done: false }] }],
      }),
      'due',
    )!;
    expect(s.lines.map((l) => `${l.text} | ${l.pill}`)).toEqual(['Promised: Email mentor | 3 days late', 'Cafe refs | 2 days late', 'Pay hostel fee | 1 day late', 'Dentist | 16:30', 'Buy oats | due today']);
    expect(s.lines[0]!.tick).toEqual({ kind: 'quest', date: addDays(TODAY, -3), id: 'q1' });
    expect(s.lines[1]!.tick).toEqual({ kind: 'dated', id: 'Cafe refs' });
    expect(s.lines[2]!.tick).toBeUndefined();
  });

  it('lets go of promises older than two weeks or before a fresh start', () => {
    const logs = [
      { date: addDays(TODAY, -20), quests: [{ id: 'a', text: 'Too old', done: false, by: 'talk' as const }] },
      { date: addDays(TODAY, -4), quests: [{ id: 'b', text: 'Before fresh', done: false, by: 'talk' as const }] },
    ];
    expect(sec(input({ logs }), 'due')?.lines.map((l) => l.text)).toEqual(['Promised: Before fresh']);
    expect(sec(input({ logs, freshDay: addDays(TODAY, -2) }), 'due')).toBeUndefined();
  });

  it('coming up: dated items within 7 days and exams within 14, with days left, soonest first', () => {
    const subjects: StudySubject[] = [
      { id: 's1', ...base, name: 'Operating Systems', code: 'CS301', examDate: addDays(TODAY, 9) },
      { id: 's2', ...base, name: 'Maths', examDate: addDays(TODAY, 20) },
      { id: 's3', ...base, name: 'Physics', examDate: addDays(TODAY, 3), archivedAt: AT },
      { id: 's4', ...base, name: 'DBMS', examDate: addDays(TODAY, 2) },
    ];
    const s = sec(
      input({
        subjects,
        dated: [dated('Booking page', addDays(TODAY, 4)), dated('Dental call', addDays(TODAY, 1), { time: '10:00' }), dated('Far away', addDays(TODAY, 8)), dated('DBMS mid-sem', addDays(TODAY, 2), { kind: 'exam' })],
      }),
      'coming',
    )!;
    expect(s.lines.map((l) => `${l.text} | ${l.pill}`)).toEqual(['Dental call | tomorrow', 'DBMS mid-sem | in 2 days', 'Booking page | in 4 days', 'Exam: Operating Systems | in 9 days']);
  });

  it('puts an exam today with what is due today', () => {
    const s = sec(input({ subjects: [{ id: 's', ...base, name: 'OS', examDate: TODAY, examTime: '10:00' }] }), 'due')!;
    expect(s.lines.map((l) => `${l.text} | ${l.pill}`)).toEqual(['Exam: OS | 10:00']);
  });

  it('yesterday: routines done of scheduled, what was missed, food against targets, mood as a number', () => {
    const s = sec(
      input({
        routines: [routine('Gym'), routine('Read'), routine('Deep work')],
        routineLogs: [rlog('Gym', Y), rlog('Read', Y)],
        meals: [{ nutrition: { kcal: 1200, proteinG: 70 } }, { nutrition: { kcal: 650.4, proteinG: 42 } }],
        targets: { kcal: 2200, proteinG: 150 },
        checkins: [
          { at: `${Y}T21:00:00.000Z`, mood: 4 },
          { at: `${Y}T09:00:00.000Z`, mood: 2 },
        ],
      }),
      'yesterday',
    )!;
    expect(s.lines.map((l) => l.text)).toEqual(['Routines: 2 of 3 done', 'Missed: Deep work', 'Food: 1,850 of 2,200 kcal, 112 of 150 g protein', 'Mood 4 of 5']);
  });

  it('yesterday: the daily checks missed, four named at most', () => {
    expect(sec(input({ yesterdayMissed: ['weight', 'progress photo'] }), 'yesterday')!.lines.map((l) => l.text)).toEqual(['Checks missed: weight, progress photo']);
    expect(sec(input({ yesterdayMissed: ['a', 'b', 'c', 'd', 'e', 'f'] }), 'yesterday')!.lines[0]!.text).toBe('Checks missed: a, b, c, d and 2 more');
    expect(sec(input({ yesterdayMissed: [] }), 'yesterday')).toBeUndefined();
  });

  it('yesterday: food with no targets, or with no numbers', () => {
    expect(sec(input({ meals: [{ nutrition: { kcal: 500 } }] }), 'yesterday')!.lines[0]!.text).toBe('Food: 500 kcal');
    expect(sec(input({ meals: [{}, {}] }), 'yesterday')!.lines[0]!.text).toBe('Food: 2 meals logged, no numbers yet');
  });

  it('a routine made today does not count for yesterday', () => {
    expect(sec(input({ routines: [routine('New', { createdAt: `${TODAY}T08:00:00` })] }), 'yesterday')).toBeUndefined();
  });

  it('people: up to three quiet past their usual gap, most overdue first; 21 days for family with no gap', () => {
    const people = [
      person('Mentor', { contactEveryDays: 14, lastContact: addDays(TODAY, -21) }),
      person('Client', { circle: 'client', contactEveryDays: 10, lastContact: addDays(TODAY, -16) }),
      person('Mom', { circle: 'family', contactEveryDays: 0, lastContact: addDays(TODAY, -30) }),
      person('Stranger', { circle: 'other', contactEveryDays: 0, lastContact: addDays(TODAY, -90) }),
      person('Aarav', { contactEveryDays: 5, lastContact: addDays(TODAY, -4) }),
      person('Never', { contactEveryDays: 5 }),
      person('Gym', { contactEveryDays: 7, lastContact: addDays(TODAY, -9) }),
    ];
    const s = sec(input({ people }), 'people')!;
    expect(s.lines.map((l) => `${l.text} | ${l.pill}`)).toEqual(['Mom | 30 days, usually 21', 'Mentor | 21 days, usually 14', 'Client | 16 days, usually 10']);
    expect(usualGap({ circle: 'other', contactEveryDays: 0 })).toBeUndefined();
  });

  it('this week: promises kept, and a streak one miss from breaking', () => {
    const days = [1, 2, 3, 4].map((n) => addDays(TODAY, -n - 1));
    const gym = routine('gym', { name: 'Gym', shields: 0, shieldWeek: weekKey(TODAY) });
    const run = routine('run', { name: 'Run', shields: 1, shieldWeek: weekKey(TODAY) });
    const read = routine('read', { name: 'Read', shields: 0, shieldWeek: weekKey(TODAY) });
    const s = sec(
      input({
        routines: [gym, run, read],
        routineLogs: [...days.map((d) => rlog('gym', d)), ...days.map((d) => rlog('run', d)), rlog('read', Y)],
        logs: [{ date: addDays(TODAY, -2), quests: [{ id: 'a', text: 'x', done: true, by: 'talk' }, { id: 'b', text: 'y', done: false, by: 'talk' }] }],
      }),
      'week',
    )!;
    expect(s.lines.map((l) => l.text)).toEqual(['Kept 1 of 2 promises this week', 'Gym: 4-day streak at risk, no shield left']);
  });

  it('with money left out: no bills, no money area, no amounts', () => {
    const i = input({
      money: false,
      dated: [dated('Rent', TODAY, { kind: 'bill' }), dated('Pay Rs 500 to Ravi', TODAY), dated('Invest', TODAY, { area: 'money' })],
      routines: [routine('Budget', { area: 'money' })],
    });
    const text = briefText(buildBrief(i));
    expect(text).not.toMatch(/Rent|Invest|500|Budget/);
    expect(ids(i)).toEqual(['due']);
  });

  it('reads as text, as sentences and as digest lines', () => {
    const i = input({ dated: [dated('Cafe refs', addDays(TODAY, -2)), dated('Dental call', addDays(TODAY, 1))], routines: [routine('Gym', { name: 'Gym', createdAt: `${TODAY}T08:00:00` })] });
    const sections = buildBrief(i);
    expect(briefText(sections)).toBe('Today:\n- Gym\nLate and due today:\n- Cafe refs (2 days late)\nComing up:\n- Dental call (tomorrow)');
    expect(briefSentences(sections)).toEqual(['Today.', 'Gym.', 'Late and due today.', 'Cafe refs, 2 days late.', 'Coming up.', 'Dental call, tomorrow.']);
    expect(briefDigestLines(sections)).toEqual(['Cafe refs (2 days late)', 'Dental call (tomorrow)']);
    expect(daysLeftWords(0)).toBe('today');
  });
});

describe('the Drive backup reminder in the brief', () => {
  it('is a line under late and due today only when given', () => {
    expect(buildBrief(input()).some((s) => s.lines.some((l) => l.key === 'backup-drive'))).toBe(false);
    const due = buildBrief(input({ backupNote: 'Backup is 9 days old' })).find((s) => s.id === 'due');
    expect(due?.lines.at(-1)).toEqual({ key: 'backup-drive', text: 'Backup is 9 days old', tone: 'late' });
  });
});
