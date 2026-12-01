import { describe, expect, it } from 'vitest';
import type { Routine, RoutineLog } from '@/data/types';
import type { CheckFacts } from '@/features/coach/checks';
import { addDays } from '@/lib/dates';
import { buildWeek, lastFullWeek, mondayOf, weekLabel, weekLine, weekText, type WeekInput, type WeekLog } from './build';

// Mon 23 Nov 2026 to Sun 29 Nov 2026; today is Tue 1 Dec.
const MON = '2026-11-23';
const TODAY = '2026-12-01';
const NOW = new Date(2026, 11, 1, 20, 0);

const empty: CheckFacts = { photos: 0, meals: 0, talked: false, planned: false };
const all: CheckFacts = { weightKg: 72, sleepHours: 7, screenMin: 120, photos: 1, meals: 3, talked: true, planned: true, ticked: { suppAm: true, suppPm: true } };

function days(from: string, n: number): string[] {
  return Array.from({ length: n }, (_, k) => addDays(from, k));
}

function input(over: Partial<WeekInput> = {}): WeekInput {
  return { start: MON, today: TODAY, now: NOW, rolloverHour: 4, money: true, facts: {}, routines: [], routineLogs: [], logs: [], instagram: [], meals: [], study: [], spends: [], ...over };
}

const routine = (id: string, name: string, extra: Partial<Routine> = {}): Routine =>
  ({ id, name, pillar: 'BODY', subStat: 'Endurance', weight: 1, days: [], streak: 0, shields: 1, archived: false, sortOrder: 0, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', ...extra }) as Routine;
const rlog = (routineId: string, date: string, done = true): RoutineLog => ({ id: `${routineId}${date}`, routineId, date, done, shielded: false, createdAt: '', updatedAt: '' });

describe('week dates', () => {
  it('finds the Monday and the last full week', () => {
    expect(mondayOf('2026-11-29')).toBe(MON);
    expect(mondayOf(MON)).toBe(MON);
    expect(lastFullWeek(TODAY)).toBe(MON);
    expect(weekLabel(MON)).toBe('Mon 23 Nov to Sun 29 Nov');
  });
});

describe('buildWeek', () => {
  it('drops every section with no data', () => {
    const w = buildWeek(input());
    expect(w.sections).toEqual([]);
    expect(w.change).toBeUndefined();
    expect(weekText(w)).toContain('Nothing logged that week.');
    expect(weekLine(w)).toBe('');
  });

  it('counts checks hit of possible and names the worst one as a fact', () => {
    const facts: Record<string, CheckFacts> = {};
    days(MON, 7).forEach((d, k) => (facts[d] = k < 2 ? { ...all } : { ...all, weightKg: undefined }));
    const w = buildWeek(input({ facts }));
    expect(w.checks.possible).toBe(63);
    expect(w.checks.hit).toBe(58);
    expect(w.sections[0]!.lines[0]).toBe('58 of 63 hit');
    expect(w.change).toBe('Weight logged 2 of 7 days');
  });

  it('has no change line when every check was hit', () => {
    const facts = Object.fromEntries(days(MON, 7).map((d) => [d, all]));
    expect(buildWeek(input({ facts })).change).toBeUndefined();
  });

  it('does not count open checks of today in the current week', () => {
    const start = '2026-11-30';
    const facts = { [start]: empty, [TODAY]: empty };
    const w = buildWeek(input({ start, facts, now: new Date(2026, 11, 1, 9, 0) }));
    // Monday: all 9 missed. Today at 09:00 nothing is due yet.
    expect(w.checks).toMatchObject({ hit: 0, possible: 9 });
    expect(w.days).toBe(2);
    expect(weekText(w)).toContain('so far, 2 days');
  });

  it('counts routines done of scheduled and the least kept', () => {
    const run = routine('r1', 'Run');
    const read = routine('r2', 'Read', { days: [1, 3, 5] });
    const logs = [...days(MON, 7).map((d) => rlog('r1', d)), rlog('r2', MON)];
    const w = buildWeek(input({ routines: [run, read], routineLogs: logs }));
    const s = w.sections.find((x) => x.id === 'routines')!;
    expect(s.lines).toEqual(['8 of 10 done', 'Least kept: Read, 1 of 3']);
  });

  it('leaves money routines and money out with excludeMoney', () => {
    const bills = routine('r1', 'Pay bills', { area: 'money' } as Partial<Routine>);
    const spends = [{ date: MON, amount: 500, kind: 'out' as const }];
    const on = buildWeek(input({ routines: [bills], routineLogs: [rlog('r1', MON)], spends }));
    expect(on.sections.map((s) => s.id)).toEqual(['routines', 'money']);
    expect(on.sections.find((s) => s.id === 'money')!.lines[0]).toBe('Out: ₹500 in 1 line');
    const off = buildWeek(input({ money: false, routines: [bills], routineLogs: [rlog('r1', MON)], spends }));
    expect(off.sections).toEqual([]);
    expect(weekText(off)).not.toMatch(/₹|500/);
  });

  it('compares weight, screen time and Instagram with the week before', () => {
    const logs: WeekLog[] = [
      ...days(addDays(MON, -7), 7).map((date) => ({ date, weightKg: 73, screenMin: 150 })),
      ...days(MON, 7).map((date) => ({ date, weightKg: 72.5, sleepHours: 7, screenMin: 120 })),
    ];
    const instagram = [
      { date: addDays(MON, -3), value: 90 },
      { date: MON, value: 60 },
      { date: addDays(MON, 1), value: 40 },
    ];
    const w = buildWeek(input({ logs, instagram }));
    expect(w.weightChange).toBe(-0.5);
    const body = w.sections.find((s) => s.id === 'body')!.lines;
    expect(body[0]).toBe('Weight: 72.5 kg average, -0.5 kg on the week before (7 weigh-ins)');
    expect(body[1]).toBe('Sleep: 7 h a night on 7 nights');
    const phone = w.sections.find((s) => s.id === 'phone')!.lines;
    expect(phone).toEqual(['Screen time: 2 h a day, 30 min less than the week before', 'Instagram: 50 min a day, 40 min less than the week before']);
    expect(weekLine(w)).toBe('Week of Mon 23 Nov: weight -0.5 kg on the week before');
  });

  it('averages protein over days logged against the target, and adds study minutes', () => {
    const meals = [
      { date: MON, nutrition: { proteinG: 60 } },
      { date: MON, nutrition: { proteinG: 40 } },
      { date: addDays(MON, 2), nutrition: { proteinG: 140 } },
    ];
    const study = [
      { date: MON, minutes: 50 },
      { date: addDays(MON, 3), minutes: 70 },
    ];
    const w = buildWeek(input({ meals, proteinTarget: 140, study }));
    expect(w.sections.find((s) => s.id === 'body')!.lines).toEqual(['Protein: 120 g a day against 140 g, on 2 days logged']);
    expect(w.sections.find((s) => s.id === 'study')!.lines).toEqual(['2 h over 2 days']);
  });

  it('counts promises kept in the week', () => {
    const logs: WeekLog[] = [{ date: MON, quests: [{ id: 'a', pillar: 'WORK', text: 'Ship it', reward: '', done: true, by: 'talk' }, { id: 'b', pillar: 'WORK', text: 'Call', reward: '', done: false, by: 'talk' }] } as WeekLog];
    const w = buildWeek(input({ logs }));
    expect(w.sections.find((s) => s.id === 'promises')!.lines).toEqual(['Kept 1 of 2']);
  });
});
