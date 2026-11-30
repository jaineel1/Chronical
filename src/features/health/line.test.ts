import { describe, expect, it } from 'vitest';
import { HEALTH_LINE_CHARS, HEALTH_TEMPLATE, healthKeyInfo, healthNumber, healthValueText, parseHealthLine } from './line';

const TODAY = '2026-11-30';

describe('parseHealthLine', () => {
  it('reads the full line', () => {
    const p = parseHealthLine('health 2026-11-30 steps=11352 sleep=6.5 weight=72.4 active=520 resting=58 workout=62 distance=7.2', TODAY);
    expect(p).toEqual({
      date: TODAY,
      dated: true,
      values: { steps: 11352, sleep: 6.5, weight: 72.4, active: 520, resting: 58, workout: 62, distance: 7.2 },
      refused: [],
      ignored: [],
    });
  });

  it('takes keys in any order, the date anywhere, and no date as today', () => {
    expect(parseHealthLine('health weight=72.4 steps=900', TODAY)).toMatchObject({ date: TODAY, dated: false, values: { weight: 72.4, steps: 900 } });
    expect(parseHealthLine('Health: steps=5 2026-11-29', TODAY)).toMatchObject({ date: '2026-11-29', values: { steps: 5 } });
    expect(parseHealthLine('health yesterday sleep=7', TODAY)).toMatchObject({ date: '2026-11-29', values: { sleep: 7 } });
  });

  it('is not a health line unless every word is a date or a pair', () => {
    expect(parseHealthLine('health is fine today', TODAY)).toBeNull();
    expect(parseHealthLine('health', TODAY)).toBeNull();
    expect(parseHealthLine('health 2026-11-30', TODAY)).toBeNull();
    expect(parseHealthLine('healthy steps=5', TODAY)).toBeNull();
    expect(parseHealthLine('I walked steps=5', TODAY)).toBeNull();
    expect(parseHealthLine('health steps=5 felt good', TODAY)).toBeNull();
    expect(parseHealthLine('health =5', TODAY)).toBeNull();
    expect(parseHealthLine(42 as unknown as string, TODAY)).toBeNull();
  });

  it('ignores unknown keys and empty values', () => {
    const p = parseHealthLine('health steps=10 vo2=45 mood=3 weight=', TODAY);
    expect(p?.values).toEqual({ steps: 10 });
    expect(p?.ignored).toEqual(['vo2', 'mood']);
    expect(p?.refused).toEqual([]);
  });

  it('refuses the absurd and keeps the rest', () => {
    const p = parseHealthLine('health steps=-4 sleep=30 weight=7 resting=400 active=abc workout=62 distance=500', TODAY);
    expect(p?.values).toEqual({ workout: 62 });
    expect(p?.refused).toHaveLength(6);
    expect(p?.refused.join(' ')).toContain('sleep=30: outside 0 to 24 h');
    expect(p?.refused.join(' ')).toContain('active=abc: not a number');
  });

  it('refuses a date in the future, more than 7 days back, or not real, and then keeps nothing', () => {
    for (const d of ['2026-12-01', '2026-11-22', '2026-02-30']) {
      const p = parseHealthLine(`health ${d} steps=5`, TODAY);
      expect(p?.date, d).toBeUndefined();
      expect(p?.values, d).toEqual({});
      expect(p?.refused[0], d).toMatch(/^date/);
    }
    expect(parseHealthLine('health 2026-11-23 steps=5', TODAY)?.date).toBe('2026-11-23');
  });

  it('reads aliases, units and number shapes', () => {
    const p = parseHealthLine('health rhr=58bpm kg=72,4 km=7.24km energy=1,520kcal sleep=6:30 step=1,00,000', TODAY);
    expect(p?.values).toEqual({ resting: 58, weight: 72.4, distance: 7.24, active: 1520, sleep: 6.5, steps: 100000 });
  });

  it('rounds to the places kept', () => {
    expect(parseHealthLine('health steps=11352.7 sleep=6.4833333 weight=72.46', TODAY)?.values).toEqual({ steps: 11353, sleep: 6.48, weight: 72.5 });
  });

  it('reads only the first line and the first 300 characters', () => {
    expect(parseHealthLine('\nhealth steps=5\nsleep=7', TODAY)?.values).toEqual({ steps: 5 });
    const long = `health steps=5 ${'x=1 '.repeat(100)}sleep=7`;
    expect(long.length).toBeGreaterThan(HEALTH_LINE_CHARS);
    expect(parseHealthLine(long, TODAY)?.values).toEqual({ steps: 5 });
  });

  it('the last of a key given twice wins', () => {
    expect(parseHealthLine('health steps=5 steps=6', TODAY)?.values).toEqual({ steps: 6 });
  });
});

describe('healthNumber', () => {
  it('refuses a wrong unit and junk', () => {
    expect(healthNumber('72lb', healthKeyInfo('weight'))).toBeNull();
    expect(healthNumber('1e5', healthKeyInfo('steps'))).toBeNull();
    expect(healthNumber('6:30', healthKeyInfo('workout'))).toBeNull();
    expect(healthNumber('NaN', healthKeyInfo('steps'))).toBeNull();
  });
});

describe('the template', () => {
  it('starts with health and names every key', () => {
    expect(HEALTH_TEMPLATE.startsWith('health ')).toBe(true);
    for (const k of ['steps', 'sleep', 'weight', 'active', 'resting', 'workout', 'distance']) expect(HEALTH_TEMPLATE).toContain(`${k}=`);
  });

  it('values read plainly', () => {
    expect(healthValueText('steps', 11352)).toBe('steps 11,352');
    expect(healthValueText('sleep', 6.5)).toBe('sleep 6.5 h');
    expect(healthValueText('resting', 58)).toBe('resting heart rate 58 bpm');
  });
});

describe('Shortcut lists', () => {
  it('adds up the buckets of a total and keeps the first reading', () => {
    expect(parseHealthLine('health steps=4084 / 0', '2026-11-30')?.values).toEqual({ steps: 4084 });
    expect(parseHealthLine('health steps=4000 / 84 weight=72.4 / 72.9', '2026-11-30')?.values).toEqual({ steps: 4084, weight: 72.4 });
    expect(parseHealthLine('health steps=4084, 10', '2026-11-30')?.values).toEqual({ steps: 4094 });
  });
  it('still refuses prose', () => {
    expect(parseHealthLine('health is fine today', '2026-11-30')).toBeNull();
  });
});
