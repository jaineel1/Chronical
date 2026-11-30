import { describe, expect, it } from 'vitest';
import type { Checkin, DayLog } from '@/data/types';
import { addDays } from '@/lib/dates';
import { checkinLine, chipWords, dayAverages, fewWords, moodOf, moodWord, patterns, series, topFeelings, weekCompare, whenOf } from './lib';

const TODAY = '2026-11-29';
let n = 0;
function ci(ago: number, mood: number, feelings?: string[], hour = 20): Checkin {
  const date = addDays(TODAY, -ago);
  n++;
  return { id: `c${n}`, createdAt: '', updatedAt: '', date, at: `${date}T${String(hour).padStart(2, '0')}:00:00`, mood, ...(feelings ? { feelings } : {}) };
}
function log(ago: number, extra: Partial<DayLog>): DayLog {
  return { id: `l${ago}`, createdAt: '', updatedAt: '', date: addDays(TODAY, -ago), urgesResisted: 0, scrollSessions: 0, affirmations: [], quests: [], stats: [], warnings: [], insights: [], ...extra };
}

describe('mood words', () => {
  it('names the five steps and reads numbers and words, never a guess', () => {
    expect(moodWord(1)).toBe('Very low');
    expect(moodWord(5)).toBe('Very good');
    expect(moodOf(3)).toBe(3);
    expect(moodOf('4')).toBe(4);
    expect(moodOf(' very  LOW ')).toBe(1);
    expect(moodOf('okay')).toBe(3);
    for (const bad of [0, 6, 3.5, '7', 'meh', 'great', null, undefined, true, Number.NaN]) expect(moodOf(bad), String(bad)).toBeUndefined();
  });
});

describe('how he has been', () => {
  it('averages each day and lays out the last 30 days', () => {
    const rows = [ci(0, 2), ci(0, 4), ci(2, 5)];
    expect(dayAverages(rows).get(TODAY)).toBe(3);
    const s = series(rows, TODAY);
    expect(s).toHaveLength(30);
    expect(s[29]).toEqual({ date: TODAY, mood: 3 });
    expect(s[27]!.mood).toBe(5);
    expect(s[28]!.mood).toBeNull();
  });

  it('compares the last 7 days with the 7 before, with the days each rests on', () => {
    const rows = [ci(0, 4), ci(6, 2), ci(7, 1), ci(13, 3), ci(14, 5)];
    expect(weekCompare(rows, TODAY)).toEqual({ last: 3, lastDays: 2, before: 2, beforeDays: 2 });
    expect(weekCompare([ci(0, 4)], TODAY)).toEqual({ last: 4, lastDays: 1, before: undefined, beforeDays: 0 });
  });

  it('counts the feelings named most, and offers his own words after the common eight', () => {
    const rows = [ci(3, 3, ['tired', 'flat']), ci(2, 3, ['tired']), ci(1, 3, ['flat']), ci(0, 3, ['proud'])];
    expect(topFeelings(rows, 3)).toEqual([
      { word: 'flat', count: 2 },
      { word: 'tired', count: 2 },
      { word: 'proud', count: 1 },
    ]);
    const chips = chipWords(rows);
    expect(chips.slice(0, 8)).toContain('tired');
    expect(chips.slice(8)).toEqual(['flat', 'proud']);
  });

  it('says one check-in as a line, and days in words', () => {
    expect(checkinLine({ ...ci(0, 3, ['tired'], 9), note: 'Short night.' })).toBe('09:00, Okay, tired: Short night.');
    expect(whenOf(TODAY, TODAY)).toBe('today');
    expect(whenOf(addDays(TODAY, -1), TODAY)).toBe('yesterday');
    expect(whenOf('2026-11-27', TODAY)).toBe('Fri 27 Nov');
    expect(fewWords('Client went quiet on the invoice and I slept five hours', 30)).toBe('Client went quiet on the...');
  });
});

describe('what goes with better days', () => {
  /** 15 days: 9 of 7 h or more at mood 4, 6 under 6 h at mood 2 or 3. */
  function sleepWorld() {
    const rows: Checkin[] = [];
    const logs: DayLog[] = [];
    for (let i = 0; i < 9; i++) {
      rows.push(ci(i, 4));
      logs.push(log(i, { sleepHours: 7.5 }));
    }
    for (let i = 9; i < 15; i++) {
      rows.push(ci(i, i % 2 ? 3 : 2));
      logs.push(log(i, { sleepHours: 5 }));
    }
    return { rows, logs };
  }

  it('says sleep in his numbers, with the days on each side', () => {
    const { rows, logs } = sleepWorld();
    expect(patterns(rows, logs)).toEqual(['On the 9 days you slept 7 hours or more, your mood averaged 4. On the 6 days under 6 hours, 2.5.']);
  });

  it('says nothing with fewer than 10 days of check-ins', () => {
    const { rows, logs } = sleepWorld();
    expect(patterns(rows.slice(0, 9), logs)).toEqual([]);
  });

  it('says nothing when a side has fewer than 4 days', () => {
    const { rows, logs } = sleepWorld();
    const few = logs.map((l, i) => (i >= 12 ? { ...l, sleepHours: 6.5 } : l));
    expect(patterns(rows, few)).toEqual([]);
  });

  it('says nothing without a clear gap', () => {
    const rows = Array.from({ length: 12 }, (_, i) => ci(i, i % 2 ? 3 : 4));
    const logs = rows.map((_, i) => log(i, { sleepHours: i < 6 ? 8 : 5 }));
    // 3 and 4 alternate on both sides: 3.5 against 3.5.
    expect(patterns(rows, logs)).toEqual([]);
  });

  it('leaves out the hours between 6 and 7, and days with no log', () => {
    const { rows, logs } = sleepWorld();
    const mid = [...logs.slice(0, 9), ...logs.slice(9).map((l) => ({ ...l, sleepHours: 6.5 }))];
    expect(patterns(rows, mid)).toEqual([]);
    expect(patterns(rows, [])).toEqual([]);
  });

  it('says workout days and phone-free evenings, each with its counts', () => {
    const rows: Checkin[] = [];
    const logs: DayLog[] = [];
    for (let i = 0; i < 12; i++) {
      const good = i < 5;
      rows.push(ci(i, good ? 4 : 3));
      logs.push(log(i, { workoutMin: good ? 45 : 0, ...(i < 10 ? { phoneFreeEvening: good } : {}) }));
    }
    expect(patterns(rows, logs)).toEqual([
      'On the 5 days you worked out, your mood averaged 4. On the 7 days without a workout, 3.',
      'On the 5 evenings your phone stayed away, your mood averaged 4. On the 5 evenings it did not, 3.',
    ]);
  });
});
