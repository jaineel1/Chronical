import { describe, expect, it } from 'vitest';
import { dailyChecks, minutesInto, stateWords, suppSlot, type CheckFacts } from './checks';

const DAY = '2026-12-01';
const none: CheckFacts = { photos: 0, meals: 0, talked: false, planned: false };
const at = (iso: string) => new Date(iso);
const stateOf = (now: string, facts: CheckFacts = none, date = DAY) => Object.fromEntries(dailyChecks(date, at(now), 4, facts).map((c) => [c.id, c.state]));

describe('minutesInto', () => {
  it('counts past midnight on into the next calendar day', () => {
    expect(minutesInto(DAY, at('2026-12-01T10:30:00'))).toBe(630);
    expect(minutesInto(DAY, at('2026-12-02T01:30:00'))).toBe(24 * 60 + 90);
  });
});

describe('dailyChecks', () => {
  it('says open before each time and missed only after it', () => {
    const morning = stateOf('2026-12-01T09:00:00');
    expect(Object.values(morning).every((s) => s === 'open')).toBe(true);
    const noon = stateOf('2026-12-01T12:00:00');
    expect(noon.weight).toBe('missed');
    expect(noon.photo).toBe('missed');
    expect(noon.suppAm).toBe('missed');
    expect(noon.food).toBe('open');
    expect(stateOf('2026-12-01T15:00:00').food).toBe('missed');
  });

  it('never calls a night check missed on its own day, even after midnight before the rollover', () => {
    const late = stateOf('2026-12-02T03:59:00');
    expect(late.suppPm).toBe('open');
    expect(late.plan).toBe('open');
    expect(late.talk).toBe('open');
    expect(late.screen).toBe('open');
    const after = stateOf('2026-12-02T04:00:00');
    expect(after.suppPm).toBe('missed');
    expect(after.screen).toBe('missed');
  });

  it('reads done from the facts, with the stored number', () => {
    const facts: CheckFacts = { weightKg: 72.4, sleepHours: 7, screenMin: 310, photos: 1, meals: 3, talked: true, planned: true, ticked: { suppAm: true }, routines: { pm: true } };
    const checks = dailyChecks(DAY, at('2026-12-02T05:00:00'), 4, facts);
    expect(checks.every((c) => c.state === 'done')).toBe(true);
    expect(stateWords(checks.find((c) => c.id === 'weight')!)).toBe('Done, 72.4 kg');
    expect(stateWords(checks.find((c) => c.id === 'screen')!)).toBe('Done, 5 h 10 min');
  });

  it('words open rows by their time', () => {
    const checks = dailyChecks(DAY, at('2026-12-01T08:00:00'), 4, none);
    expect(stateWords(checks.find((c) => c.id === 'weight')!)).toBe('By 11:00');
    expect(stateWords(checks.find((c) => c.id === 'food')!)).toBe('By 15:00');
    expect(stateWords(checks.find((c) => c.id === 'plan')!)).toBe('Tonight');
  });

  it('a past day: every open check is missed', () => {
    const s = stateOf('2026-12-02T10:00:00', { ...none, weightKg: 70 }, '2026-11-30');
    expect(s.weight).toBe('done');
    expect(s.plan).toBe('missed');
  });
});

describe('suppSlot', () => {
  it('reads morning and night from the name, then the window', () => {
    expect(suppSlot({ name: 'Morning supplements' })).toBe('am');
    expect(suppSlot({ name: 'Supplements at night' })).toBe('pm');
    expect(suppSlot({ name: 'Supplements', window: '07:00-08:00' })).toBe('am');
    expect(suppSlot({ name: 'Supplements', window: '22:00-22:30' })).toBe('pm');
    expect(suppSlot({ name: 'Supplements' })).toBeUndefined();
    expect(suppSlot({ name: 'Morning run' })).toBeUndefined();
  });
});
