import { describe, expect, it } from 'vitest';
import { addDays } from '@/lib/dates';
import { best, chartPoints, daily, level, monthTotal, pace, perWeek28, stalled, trend, weekStart, weeks, type Day } from './series';
import { fmtNum, fmtSigned, paceShort, paceText, trendText, withUnit } from './format';

const today = '2026-11-26';
const ago = (n: number) => addDays(today, -n);

describe('daily', () => {
  it('keeps the best of a day in the direction of better, the last when unset, the total for sums', () => {
    const r = [
      { date: ago(1), value: 70 },
      { date: ago(1), value: 72.5 },
      { date: ago(1), value: 71 },
      { date: ago(0), value: 5 },
    ];
    expect(daily(r, { better: 'up' })).toEqual([{ date: ago(1), value: 72.5 }, { date: ago(0), value: 5 }]);
    expect(daily(r, { better: 'down' })[0]!.value).toBe(70);
    expect(daily(r)[0]!.value).toBe(71);
    expect(daily(r, { sum: true })[0]!.value).toBe(213.5);
  });
});

describe('trend', () => {
  it('compares 7-day averages when there are 5 or more readings in 14 days (noise)', () => {
    const days: Day[] = [];
    for (let i = 13; i >= 0; i--) days.push({ date: ago(i), value: (i >= 7 ? 75 : 74.5) + (i % 2 ? 0.6 : -0.6) });
    const t = trend(days, today);
    expect(t.kind).toBe('avg7');
    if (t.kind === 'avg7') expect(t.change).toBeCloseTo(-0.5, 0);
  });

  it('with sparse data, compares the last reading with the one about 28 days earlier', () => {
    const days = [ago(60), ago(30), ago(20), ago(2)].map((date, i) => ({ date, value: 60 + i * 2 }));
    const t = trend(days, today);
    expect(t).toMatchObject({ kind: 'span', now: 66, before: 62, change: 4, days: 28, from: ago(30), to: ago(2) });
    expect(trend([{ date: ago(1), value: 1 }], today)).toEqual({ kind: 'none' });
    expect(trend([], today)).toEqual({ kind: 'none' });
  });

  it('a sum tracker compares weekly totals over 4 weeks with the 4 before', () => {
    const days = [{ date: ago(40), value: 4000 }, { date: ago(10), value: 12000 }, { date: ago(3), value: 4000 }];
    expect(trend(days, today, { sum: true })).toEqual({ kind: 'weekly', now: 4000, before: 1000, change: 3000 });
    expect(trend([{ date: ago(3), value: 8 }], today, { sum: true })).toEqual({ kind: 'weekly', now: 2 });
  });
});

describe('pace', () => {
  const falling = Array.from({ length: 28 }, (_, i) => ({ date: ago(27 - i), value: 76 - (i * 0.4) / 7 }));

  it('says what each week needs against what the last 28 days gave', () => {
    const p = pace(falling, today, { target: 68, targetDate: addDays(today, 70) });
    expect(p.kind).toBe('due');
    if (p.kind !== 'due') return;
    expect(p.basis).toBe('avg7');
    expect(p.got).toBeCloseTo(-0.4, 2);
    expect(p.need).toBeLessThan(-0.6);
    expect(p.onPace).toBe(false);
    expect(paceText(p, 'kg', today)).toMatch(/^target 68 kg by .*in 70 days: needs -0\.\d+ a week; the last 28 days gave -0\.4 a week, behind$/);
    expect(paceShort(p, 'kg')).toMatch(/^Behind: needs -0\.\d+ a week$/);
  });

  it('on pace when the weeks bring enough', () => {
    const p = pace(falling, today, { target: 74, targetDate: addDays(today, 70), better: 'down' });
    expect(p).toMatchObject({ kind: 'due', onPace: true });
  });

  it('past the date, or with the target reached, says that instead', () => {
    expect(pace(falling, today, { target: 68, targetDate: ago(1) })).toMatchObject({ kind: 'past', target: 68 });
    expect(pace(falling, today, { target: 80, targetDate: addDays(today, 10), better: 'down' })).toMatchObject({ kind: 'reached' });
    expect(pace(falling, today, { target: 68 })).toMatchObject({ kind: 'open' });
    expect(pace(falling, today, {})).toEqual({ kind: 'none' });
    expect(paceText(pace(falling, today, { target: 68, targetDate: ago(1) }), 'kg')).toMatch(/has passed/);
  });

  it('a sum tracker counts its total from the day the target was set', () => {
    const days = [{ date: ago(40), value: 9000 }, { date: ago(10), value: 12000 }, { date: ago(3), value: 8000 }];
    const p = pace(days, today, { sum: true, target: 50000, targetDate: addDays(today, 30), targetFrom: ago(20) });
    expect(p).toMatchObject({ kind: 'due', now: 20000, left: 30000, got: 5000, onPace: false });
    expect(level(days, today, { sum: true })?.value).toBe(29000);
  });

  it('cannot tell a pace from readings that span under a week', () => {
    expect(perWeek28([{ date: ago(2), value: 1 }, { date: ago(0), value: 2 }], today)).toBeUndefined();
  });
});

describe('best, weeks, month, stall, chart', () => {
  const lifts = [60, 62.5, 65, 65, 64, 65].map((value, i) => ({ date: ago(20 - i * 4), value }));

  it('best follows better; weeks average or add up', () => {
    expect(best(lifts, { better: 'up' })?.value).toBe(65);
    expect(best(lifts, { better: 'down' })?.value).toBe(60);
    expect(best(lifts, {})).toBeUndefined();
    const w = weeks(lifts, today, 12);
    expect(w).toHaveLength(12);
    expect(w.at(-1)!.start).toBe(weekStart(today));
    expect(w[0]!.value).toBeUndefined();
    expect(weeks([{ date: today, value: 2 }, { date: today, value: 3 }], today, 2, { sum: true }).map((x) => x.value)).toEqual([0, 5]);
  });

  it('stalls after three sessions without beating the one before', () => {
    expect(stalled(lifts, { better: 'up' })).toBe(true);
    expect(stalled([...lifts, { date: today, value: 67.5 }], { better: 'up' })).toBe(false);
    expect(stalled(lifts, {})).toBe(false);
  });

  it('month total and chart points', () => {
    expect(monthTotal([{ date: '2026-10-31', value: 5 }, { date: '2026-11-02', value: 3 }, { date: today, value: 4 }], today)).toBe(7);
    expect(chartPoints(lifts, today, 10)).toHaveLength(3);
    const pts = chartPoints([{ date: ago(9), value: 3 }, { date: ago(1), value: 4 }], today, 'all', { sum: true });
    expect(pts[0]!.date).toBe(weekStart(ago(9)));
    expect(pts.reduce((a, d) => a + d.value, 0)).toBe(7);
  });
});

describe('format', () => {
  it('writes numbers the way he reads them', () => {
    expect(fmtNum(12000)).toBe('12,000');
    expect(fmtNum(72.456)).toBe('72.46');
    expect(fmtSigned(-0.4)).toBe('-0.4');
    expect(fmtSigned(0)).toBe('0');
    expect(withUnit(85, '%')).toBe('85%');
    expect(withUnit(70, 'kg')).toBe('70 kg');
    expect(trendText({ kind: 'span', now: 66, before: 62, change: 4, days: 28, from: '', to: '' }, 'kg')).toBe('+4 in 28 days (from 62)');
  });
});
