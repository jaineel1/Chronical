import { describe, expect, it } from 'vitest';
import { EASE_MAX, EASE_MIN, INTERVAL_MAX, intervalLabel, nextIntervals, recallOf, reviewMinutes, schedule, type SrsState } from './srs';

const today = '2026-11-26';
const fresh: SrsState = { due: today, interval: 0, ease: 2.5, reps: 0, lapses: 0 };
const seen: SrsState = { due: today, interval: 10, ease: 2.5, reps: 3, lapses: 0, lastReviewed: '2026-11-16' };

describe('a new card', () => {
  it('again stays due today, hard 1, good 2, easy 4', () => {
    expect(schedule(fresh, 'again', today)).toMatchObject({ due: today, interval: 0, reps: 0, lapses: 0, lastReviewed: today, ease: 2.5 });
    expect(schedule(fresh, 'hard', today)).toMatchObject({ due: '2026-11-27', interval: 1, reps: 1 });
    expect(schedule(fresh, 'good', today)).toMatchObject({ due: '2026-11-28', interval: 2, reps: 1 });
    expect(schedule(fresh, 'easy', today)).toMatchObject({ due: '2026-11-30', interval: 4, reps: 1 });
    expect(nextIntervals(fresh, today)).toEqual({ again: 0, hard: 1, good: 2, easy: 4 });
  });

  it('after again it is still new', () => {
    expect(schedule(schedule(fresh, 'again', today), 'good', today).interval).toBe(2);
  });
});

describe('a seen card', () => {
  it('again: interval 1, ease -0.2, a lapse, reps 0', () => {
    expect(schedule(seen, 'again', today)).toMatchObject({ due: '2026-11-27', interval: 1, ease: 2.3, lapses: 1, reps: 0 });
  });
  it('hard: interval x 1.2, ease -0.15', () => {
    expect(schedule(seen, 'hard', today)).toMatchObject({ interval: 12, ease: 2.35, reps: 4 });
  });
  it('good: interval x ease', () => {
    expect(schedule(seen, 'good', today)).toMatchObject({ interval: 25, ease: 2.5, reps: 4, due: '2026-12-21' });
  });
  it('easy: interval x ease x 1.3, ease +0.15', () => {
    expect(schedule(seen, 'easy', today)).toMatchObject({ interval: 33, ease: 2.65 });
  });
  it('each better grade gives more days, even from 1', () => {
    const one = { ...seen, interval: 1, ease: 1.3 };
    const n = nextIntervals(one, today);
    expect(n.again).toBe(1);
    expect(n.hard).toBeGreaterThan(n.again);
    expect(n.good).toBeGreaterThan(n.hard);
    expect(n.easy).toBeGreaterThan(n.good);
  });
  it('nextIntervals is what schedule writes', () => {
    const n = nextIntervals(seen, today);
    for (const g of ['again', 'hard', 'good', 'easy'] as const) expect(schedule(seen, g, today).interval).toBe(n[g]);
  });
});

describe('a late review', () => {
  const late = { ...seen, due: '2026-11-16', lastReviewed: '2026-11-06' }; // 10 days late
  it('gets credit for the extra days', () => {
    expect(schedule(late, 'easy', today).interval).toBe(Math.round(20 * 2.5 * 1.3));
    expect(schedule(late, 'good', today).interval).toBe(Math.round(15 * 2.5));
    expect(schedule(late, 'hard', today).interval).toBe(Math.round(12.5 * 1.2));
    expect(schedule(late, 'good', today).interval).toBeGreaterThan(schedule(seen, 'good', today).interval);
  });
  it('again still resets to 1', () => {
    expect(schedule(late, 'again', today).interval).toBe(1);
  });
});

describe('floors and caps', () => {
  it('ease never below 1.3 nor above 3', () => {
    expect(schedule({ ...seen, ease: 1.35 }, 'again', today).ease).toBe(EASE_MIN);
    expect(schedule({ ...seen, ease: 2.95 }, 'easy', today).ease).toBe(EASE_MAX);
    expect(schedule({ ...seen, ease: Number.NaN }, 'good', today).ease).toBe(2.5);
  });
  it('interval never above 365', () => {
    const long = { ...seen, interval: 300, due: '2026-01-01' };
    for (const g of ['hard', 'good', 'easy'] as const) expect(schedule(long, g, today).interval).toBe(INTERVAL_MAX);
  });
});

it('is deterministic', () => {
  const a = schedule(seen, 'good', today);
  const b = schedule(seen, 'good', today);
  expect(a).toEqual(b);
  expect(nextIntervals(seen, today)).toEqual(nextIntervals(seen, today));
});

describe('helpers', () => {
  it('labels intervals', () => {
    expect([0, 1, 15, 90, 365].map(intervalLabel)).toEqual(['today', '1 d', '15 d', '3 mo', '1 y']);
  });
  it('recall and minutes', () => {
    expect(recallOf({ again: 2, hard: 1, good: 4, easy: 1 })).toEqual({ recalled: 6, reviewed: 8 });
    expect(recallOf(undefined)).toEqual({ recalled: 0, reviewed: 0 });
    expect([0, 1, 5, 6, 8].map(reviewMinutes)).toEqual([0, 1, 1, 2, 2]);
  });
});
