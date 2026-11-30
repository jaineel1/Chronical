import { describe, expect, it } from 'vitest';
import { copiedToHealthLine } from './copied';
import { parseHealthLine } from './line';

const steps = (t: string) => parseHealthLine(copiedToHealthLine(t) ?? '', '2026-11-30')?.values.steps;

describe('copiedToHealthLine', () => {
  it('reads a bare count, a list and a sentence', () => {
    expect(steps('4084')).toBe(4084);
    expect(steps('4084\n0')).toBe(4084);
    expect(steps('4084 / 0')).toBe(4084);
    expect(steps('The steps are 4,084')).toBe(4084);
    expect(steps('health steps=5000')).toBe(5000);
  });
  it('gives nothing for text with no number', () => {
    expect(copiedToHealthLine('hello there')).toBeUndefined();
    expect(copiedToHealthLine('')).toBeUndefined();
  });
});
