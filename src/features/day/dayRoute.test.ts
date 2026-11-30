import { describe, expect, it } from 'vitest';
import { dayEyebrow, dayHeading, dayNeighbours, dayPath, isDayKey, parseDayRoute } from './dayRoute';

describe('dayRoute', () => {
  it('reads the day from /now and /food, and nothing from the other screens', () => {
    expect(parseDayRoute('/now')).toEqual({ screen: 'now' });
    expect(parseDayRoute('/now/2026-11-28')).toEqual({ screen: 'now', date: '2026-11-28' });
    expect(parseDayRoute('/food/2026-11-28/')).toEqual({ screen: 'food', date: '2026-11-28' });
    expect(parseDayRoute('/now/2026-02-30')).toEqual({ screen: 'now' });
    expect(parseDayRoute('/now/tomorrow')).toEqual({ screen: 'now' });
    expect(parseDayRoute('/upcoming')).toEqual({});
    expect(parseDayRoute('/feelings')).toEqual({});
    expect(parseDayRoute('/nowhere')).toEqual({});
  });

  it('knows a real day key', () => {
    expect(isDayKey('2026-11-29')).toBe(true);
    expect(isDayKey('2026-13-01')).toBe(false);
    expect(isDayKey(undefined)).toBe(false);
  });

  it('writes today as the bare path', () => {
    expect(dayPath('now', '2026-11-29', '2026-11-29')).toBe('/now');
    expect(dayPath('food', '2026-11-28', '2026-11-29')).toBe('/food/2026-11-28');
  });

  it('names the day: weekday, then Today, Yesterday or Tomorrow when it is one of those', () => {
    expect(dayEyebrow('2026-11-29', '2026-11-29')).toBe('Sunday · Today');
    expect(dayEyebrow('2026-11-28', '2026-11-29')).toBe('Saturday · Yesterday');
    expect(dayEyebrow('2026-11-30', '2026-11-29')).toBe('Monday · Tomorrow');
    expect(dayEyebrow('2026-12-02', '2026-11-29')).toBe('Wednesday');
    expect(dayHeading('2026-11-29')).toBe('29 November');
    expect(dayHeading('2026-12-02')).toBe('2 December');
  });

  it('Now goes 14 days ahead, Food stops at today', () => {
    expect(dayNeighbours('now', '2026-11-29', '2026-11-29')).toEqual({ prev: '2026-11-28', next: '2026-11-30' });
    expect(dayNeighbours('now', '2026-12-13', '2026-11-29')).toEqual({ prev: '2026-12-12', next: null });
    expect(dayNeighbours('now', '2026-12-12', '2026-11-29').next).toBe('2026-12-13');
    expect(dayNeighbours('food', '2026-11-29', '2026-11-29').next).toBeNull();
    expect(dayNeighbours('food', '2026-11-28', '2026-11-29').next).toBe('2026-11-29');
  });
});
