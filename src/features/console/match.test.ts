import { describe, expect, it } from 'vitest';
import { matchName, plainName } from './match';

const routines = ['Gym', 'Morning run', 'Read 20 pages', 'Skin routine AM', 'Skin routine PM'];
const find = (wanted: string) => matchName(routines, (r) => r, wanted);

describe('matchName', () => {
  it('finds an exact name whatever the case or punctuation', () => {
    expect(find('gym.')).toEqual({ kind: 'one', item: 'Gym' });
  });

  it('finds a name the words sit inside', () => {
    expect(find('the gym')).toEqual({ kind: 'one', item: 'Gym' });
    expect(find('run')).toEqual({ kind: 'one', item: 'Morning run' });
  });

  it('falls back to shared words', () => {
    expect(find('reading my pages')).toEqual({ kind: 'one', item: 'Read 20 pages' });
  });

  it('reports two equally good candidates instead of guessing', () => {
    expect(find('skin routine')).toEqual({ kind: 'many', names: ['Skin routine AM', 'Skin routine PM'] });
  });

  it('finds nothing for an unknown or empty name', () => {
    expect(find('meditation')).toEqual({ kind: 'none' });
    expect(find('  ')).toEqual({ kind: 'none' });
  });

  it('keeps names in other scripts', () => {
    expect(plainName('કવન!')).toBe('કવન');
    expect(matchName(['કવન', 'Rajan'], (n) => n, 'કવન')).toEqual({ kind: 'one', item: 'કવન' });
  });
});

describe('matchName, whole words', () => {
  it('never matches part of a word', () => {
    expect(matchName(['Rajan', 'Kavan'], (n) => n, 'Raj')).toEqual({ kind: 'none' });
    expect(matchName(['Raj', 'Rajan'], (n) => n, 'raj')).toEqual({ kind: 'one', item: 'Raj' });
  });

  it('lists several candidates sorted by name, whatever order they came in', () => {
    expect(matchName(['Skin routine PM', 'Skin routine AM'], (n) => n, 'skin routine')).toEqual({ kind: 'many', names: ['Skin routine AM', 'Skin routine PM'] });
  });
});
