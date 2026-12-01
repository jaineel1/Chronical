import { describe, expect, it } from 'vitest';
import { addDays } from '@/lib/dates';
import type { Photo } from '@/data/types';
import { cutContextText, CUT_CONTEXT_CHARS, cutSummary, paceWords, slopePerWeek, type Weigh } from './cut';
import { photoPair } from './queries';
import { targetProblem } from './write';

const TODAY = '2026-12-01';
const w = (ago: number, kg: number): Weigh => ({ date: addDays(TODAY, -ago), kg });

/** 28 days falling 0.1 kg a day from 75. */
const falling = Array.from({ length: 28 }, (_, i) => w(27 - i, Math.round((75 - i * 0.1) * 100) / 100));

describe('slopePerWeek', () => {
  it('is kg a week by least squares', () => {
    expect(slopePerWeek(falling)).toBeCloseTo(-0.7, 5);
  });
  it('needs two readings at least 7 days apart', () => {
    expect(slopePerWeek([w(0, 70)])).toBeUndefined();
    expect(slopePerWeek([w(3, 71), w(0, 70)])).toBeUndefined();
  });
});

describe('cutSummary', () => {
  it('averages the last 7 days against the 7 before', () => {
    const s = cutSummary(falling, undefined, TODAY);
    expect(s.thisWeekN).toBe(7);
    expect(s.thisWeek).toBeCloseTo(72.6, 5);
    expect(s.lastWeek).toBeCloseTo(73.3, 5);
    expect(s.change).toBeCloseTo(-0.7, 5);
    expect(s.trend).toHaveLength(28);
    expect(s.trend[0]!.date < s.trend[1]!.date).toBe(true);
    expect(s.paceNeeded).toBeUndefined();
  });

  it('gives the pace needed and days left against a target, tight above 1% a week', () => {
    const easy = cutSummary(falling, { targetKg: 70, byDate: addDays(TODAY, 70) }, TODAY);
    expect(easy.daysLeft).toBe(70);
    expect(easy.toGo).toBeCloseTo(-2.6, 5);
    expect(easy.paceNeeded).toBeCloseTo(-0.26, 5);
    expect(easy.tight).toBe(false);
    const tight = cutSummary(falling, { targetKg: 70, byDate: addDays(TODAY, 14) }, TODAY);
    expect(tight.paceNeeded).toBeCloseTo(-1.3, 5);
    expect(tight.tight).toBe(true);
  });

  it('gives a pace since the start when one is set', () => {
    const s = cutSummary(falling, { targetKg: 70, startKg: 75, startDate: addDays(TODAY, -31) }, TODAY);
    expect(s.paceSinceStart).toBeCloseTo(((72.6 - 75) / 28) * 7, 5);
  });

  it('has no pace needed once the date is past, and works with no weights', () => {
    expect(cutSummary(falling, { targetKg: 70, byDate: TODAY }, TODAY).paceNeeded).toBeUndefined();
    const none = cutSummary([], { targetKg: 70 }, TODAY);
    expect(none.current).toBeUndefined();
    expect(none.trend).toEqual([]);
  });
});

describe('words', () => {
  it('says pace with a sign', () => {
    expect(paceWords(-0.4249)).toBe('-0.42 kg a week');
    expect(paceWords(0.1)).toBe('+0.1 kg a week');
    expect(paceWords(0)).toBe('0 kg a week');
  });

  it('keeps the context under 300 characters, and says nothing with nothing', () => {
    const s = cutSummary(falling, { targetKg: 70, byDate: addDays(TODAY, 14) }, TODAY);
    const c = cutContextText(s, { targetKg: 70, byDate: addDays(TODAY, 14) })!;
    expect(c.startsWith('## Cut\nTarget 70 kg by 2026-12-15 (14 days left).')).toBe(true);
    expect(c).toContain('7-day average 72.6 kg (-0.7 on the week before).');
    expect(c).toContain('above 1% a week');
    expect(c.length).toBeLessThanOrEqual(CUT_CONTEXT_CHARS);
    expect(cutContextText(cutSummary([], undefined, TODAY), undefined)).toBeUndefined();
  });
});

describe('targetProblem', () => {
  it('refuses out of range kg and dates on the wrong side of today', () => {
    expect(targetProblem({ targetKg: 70, byDate: '2027-03-01' }, TODAY)).toBeUndefined();
    expect(targetProblem({ targetKg: 5 }, TODAY)).toMatch(/target/);
    expect(targetProblem({ byDate: TODAY }, TODAY)).toMatch(/after today/);
    expect(targetProblem({ byDate: '2027-02-30' }, TODAY)).toMatch(/after today/);
    expect(targetProblem({ startDate: '2027-01-01' }, TODAY)).toMatch(/start date/);
  });
});

describe('photoPair', () => {
  const p = (id: string, date: string, angle: Photo['angle']): Photo => ({ id, date, angle, width: 1, height: 1, path: '', createdAt: `${date}T10:00:00Z`, updatedAt: '' });
  it('sets the newest beside the newest earlier one of the same angle', () => {
    expect(photoPair([p('a', '2026-11-01', 'front'), p('b', '2026-11-20', 'side'), p('c', '2026-11-30', 'front')]).map((x) => x.id)).toEqual(['a', 'c']);
  });
  it('falls back to any earlier day, then to one photo', () => {
    expect(photoPair([p('b', '2026-11-20', 'side'), p('c', '2026-11-30', 'front')]).map((x) => x.id)).toEqual(['b', 'c']);
    expect(photoPair([p('c', '2026-11-30', 'front'), p('d', '2026-11-30', 'side')])).toHaveLength(1);
    expect(photoPair([])).toEqual([]);
  });
});
