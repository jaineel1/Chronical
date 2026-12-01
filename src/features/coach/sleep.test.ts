import { describe, expect, it } from 'vitest';
import { averageClock, parseClock, sleepFill, sleepHoursFrom } from './sleep';
import { sleepDay } from './sleepPart';

describe('parseClock', () => {
  it('reads the ways he says a time', () => {
    expect(parseClock('23:30', 'bed')).toBe('23:30');
    expect(parseClock('1am', 'bed')).toBe('01:00');
    expect(parseClock('1:15 am', 'bed')).toBe('01:15');
    expect(parseClock('11.45pm', 'bed')).toBe('23:45');
    expect(parseClock('12am', 'bed')).toBe('00:00');
    expect(parseClock('12pm', 'wake')).toBe('12:00');
    expect(parseClock('midnight', 'bed')).toBe('00:00');
    expect(parseClock('7:05', 'wake')).toBe('07:05');
    expect(parseClock(7, 'wake')).toBe('07:00');
  });

  it('reads a bare hour the way that end of the night means it', () => {
    expect(parseClock('7', 'wake')).toBe('07:00');
    expect(parseClock('11', 'bed')).toBe('23:00');
    expect(parseClock('12', 'bed')).toBe('00:00');
    expect(parseClock('2', 'bed')).toBe('02:00');
    expect(parseClock('23', 'bed')).toBe('23:00');
  });

  it('refuses what is not a time', () => {
    for (const bad of ['', 'late', '25:00', '7:75', '13pm', '0am', 'yesterday', true, null]) expect(parseClock(bad, 'bed')).toBeUndefined();
  });
});

describe('sleepHoursFrom', () => {
  it('counts across midnight', () => {
    expect(sleepHoursFrom('23:30', '07:00')).toBe(7.5);
    expect(sleepHoursFrom('01:00', '08:20')).toBe(7.33);
    expect(sleepHoursFrom('22:00', '22:00')).toBe(0);
    expect(sleepHoursFrom(undefined, '07:00')).toBeUndefined();
  });
});

describe('sleepFill', () => {
  it('fills when nothing is stored, or the stored number came from the old times', () => {
    expect(sleepFill(undefined, {}, { bed: '23:00', wake: '07:00' })).toBe(8);
    expect(sleepFill(8, { bed: '23:00', wake: '07:00' }, { bed: '00:00', wake: '07:00' })).toBe(7);
  });
  it('never replaces a number that did not come from the times', () => {
    expect(sleepFill(6.5, {}, { bed: '23:00', wake: '07:00' })).toBeUndefined();
    expect(sleepFill(6.5, { bed: '23:00', wake: '07:00' }, { bed: '00:00', wake: '07:00' })).toBeUndefined();
  });
  it('needs both times and a likely night', () => {
    expect(sleepFill(undefined, {}, { bed: '23:00' })).toBeUndefined();
    expect(sleepFill(undefined, {}, { bed: '23:00', wake: '23:30' })).toBeUndefined();
  });
});

describe('averageClock', () => {
  it('averages around midnight', () => {
    expect(averageClock(['23:30', '00:30'])).toBe('00:00');
    expect(averageClock(['22:00', '23:00', '01:00'])).toBe('23:20');
    expect(averageClock(['07:00', '08:00'], '00:00')).toBe('07:30');
    expect(averageClock([])).toBeUndefined();
  });
});

describe('sleepDay', () => {
  it('puts a bed time said alone in the evening on tomorrow', () => {
    expect(sleepDay('2026-12-01', new Date('2026-12-01T09:00:00'), true)).toBe('2026-12-01');
    expect(sleepDay('2026-12-01', new Date('2026-12-01T23:10:00'), true)).toBe('2026-12-02');
    expect(sleepDay('2026-12-01', new Date('2026-12-02T01:30:00'), true)).toBe('2026-12-02');
    expect(sleepDay('2026-12-01', new Date('2026-12-01T23:10:00'), false)).toBe('2026-12-01');
  });
});
