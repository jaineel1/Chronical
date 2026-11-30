import { describe, expect, it } from 'vitest';
import { groupDigits, stepsRing } from './stepsRing';

describe('stepsRing', () => {
  it('uses the target and caps the arc', () => {
    expect(stepsRing(5000, 10000, true)).toMatchObject({ share: 0.5, left: 5000, fromHealth: true });
    expect(stepsRing(15000, 12000, false)).toMatchObject({ share: 1, left: 0 });
  });
  it('falls back to 10,000 and treats nonsense as zero', () => {
    expect(stepsRing(undefined, undefined, false)).toMatchObject({ steps: 0, target: 10000, share: 0 });
    expect(stepsRing(-3, 0, false)).toMatchObject({ steps: 0, target: 10000 });
  });
  it('groups digits the Indian way', () => {
    expect(groupDigits(112345)).toBe('1,12,345');
  });
});
