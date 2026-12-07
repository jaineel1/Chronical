import { describe, expect, it } from 'vitest';
import { MICROS, MICRO_KEYS, microRows, overText, parseMicros, scaleMicros, sumMicros } from './micros';

describe('micros', () => {
  it('names every nutrient with its unit, once', () => {
    const keys = MICRO_KEYS.split(', ');
    expect(keys).toHaveLength(MICROS.length);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain('vitd_mcg');
    for (const k of keys) expect(k).toMatch(/^[a-z0-9]+_(g|mg|mcg)$/);
  });

  it('holds the label daily values and the upper limits that exist', () => {
    const of = (id: string) => MICROS.find((m) => m.id === id)!;
    expect([of('calcium').dv, of('iron').dv, of('vitd').dv, of('potassium').dv, of('magnesium').dv, of('zinc').dv]).toEqual([1300, 18, 20, 4700, 420, 11]);
    expect([of('zinc').ul, of('iron').ul, of('vitd').ul, of('calcium').ul]).toEqual([40, 45, 100, 2500]);
    expect(of('magnesium')).toMatchObject({ ul: 350, ulOn: 'supp' });
    expect(of('vita').ul).toBeUndefined();
    expect(of('omega3').dv).toBeUndefined();
  });

  it('reads a tool object: exact names, a few other spellings, IU for vitamin D', () => {
    const r = parseMicros({ iron_mg: 3.24, vitd_iu: 1000, 'Vitamin_C_mg': '45', fibre_g: 6, zinc_mg: 0 });
    expect(r.micros).toEqual({ iron: 3.24, vitd: 25, vitc: 45, fiber: 6 });
    expect(r.problems).toEqual([]);
  });

  it('names what it could not use and leaves it out', () => {
    const r = parseMicros({ iron_mg: 900, copper_mg: 1, calcium_mg: 'lots', b12_mcg: 2 });
    expect(r.micros).toEqual({ b12: 2 });
    expect(r.problems.join(' ')).toMatch(/iron_mg has to be a number from 0 to 200/);
    expect(r.problems.join(' ')).toMatch(/calcium_mg/);
    expect(r.problems.join(' ')).toMatch(/no copper_mg/);
    expect(parseMicros('iron').micros).toBeUndefined();
    expect(parseMicros(undefined)).toEqual({ problems: [] });
  });

  it('adds up and scales', () => {
    expect(sumMicros([{ iron: 2, vitc: 10 }, undefined, { iron: 1.5 }])).toEqual({ iron: 3.5, vitc: 10 });
    expect(scaleMicros({ iron: 3.2, calcium: 480 }, 0.5)).toEqual({ iron: 1.6, calcium: 240 });
    expect(scaleMicros(undefined, 2)).toBeUndefined();
  });

  it('compares a day with the daily value, his own target, and the limits', () => {
    const rows = microRows({ iron: 9, magnesium: 300, sodium: 2600 }, { magnesium: 400, zinc: 50 }, { iron: 8 });
    const of = (id: string) => rows.find((r) => r.spec.id === id)!;
    expect(rows.map((r) => r.spec.id)).toEqual(['sodium', 'iron', 'magnesium', 'zinc']);
    expect(of('iron')).toMatchObject({ target: 8, ownTarget: true, pct: 113, over: false });
    // Magnesium's limit is on supplements alone: 400 mg from pills is past 350, whatever the food adds.
    expect(of('magnesium')).toMatchObject({ total: 700, over: true });
    expect(overText(of('magnesium'))).toBe('Magnesium: 400 mg from supplements, above the upper limit of 350 mg a day.');
    expect(of('zinc')).toMatchObject({ over: true, pct: 455 });
    expect(of('sodium')).toMatchObject({ pct: 113, over: false });
    // Food alone never trips a supplement-only limit.
    expect(microRows({ magnesium: 600 }, {}, undefined)[0]!.over).toBe(false);
    expect(microRows({}, {}, undefined, true)).toHaveLength(MICROS.length);
  });
});
