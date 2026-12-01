import { describe, expect, it } from 'vitest';
import { placeOf, places, screenOf } from './places';

describe('placeOf', () => {
  const cases: [string, string][] = [
    ['/', 'home'],
    ['/talk', 'home'],
    ['/now', 'day'],
    ['/upcoming', 'day'],
    ['/morning', 'day'],
    ['/campfire', 'day'],
    ['/food', 'day'],
    ['/feelings', 'day'],
    ['/goals', 'journey'],
    ['/goals/abc', 'journey'],
    ['/calendar', 'more'],
    ['/journey', 'journey'],
    ['/journey/abc', 'journey'],
    ['/map', 'journey'],
    ['/trackers', 'journey'],
    ['/trackers/abc', 'journey'],
    ['/you', 'journey'],
    ['/progress', 'journey'],
    ['/work', 'journey'],
    ['/work/abc', 'journey'],
    ['/read', 'brain'],
    ['/notebook', 'brain'],
    ['/notebook/abc', 'brain'],
    ['/cards', 'brain'],
    ['/cards/review', 'brain'],
    ['/cards/deck/OS', 'brain'],
    ['/people', 'brain'],
    ['/web', 'brain'],
    ['/more', 'more'],
    ['/vault', 'more'],
    ['/vault/settings', 'more'],
    ['/sync', 'more'],
    ['/edit', 'more'],
    ['/edit/routines/abc', 'more'],
    ['/edit/people', 'more'],
    ['/somewhere-new', 'more'],
    ['/trackersx', 'more'],
    ['/cut', 'journey'],
  ];
  it.each(cases)('%s is %s in the claude.ai build', (path, place) => {
    expect(placeOf(path, true)).toBe(place);
  });

  it('puts the Morning letter at Home where Home is the letter', () => {
    expect(placeOf('/morning', false)).toBe('home');
    expect(placeOf('/', false)).toBe('home');
    expect(placeOf('/campfire', false)).toBe('day');
  });

  it('ignores a trailing slash and a query', () => {
    expect(placeOf('/trackers/', true)).toBe('journey');
    expect(placeOf('/campfire?view=weekly', true)).toBe('day');
  });
});

describe('places', () => {
  it('has five places in order, each linking to its first screen', () => {
    const ps = places(true);
    expect(ps.map((p) => p.label)).toEqual(['Home', 'Day', 'Journey', 'Brain', 'More']);
    for (const p of ps) if (p.screens.length) expect(p.to).toBe(p.screens[0]!.to);
  });

  it('drops the Letter chip from the Day where Home is the letter', () => {
    const day = (h: boolean) => places(h).find((p) => p.id === 'day')!.screens.map((s) => s.label);
    expect(day(true)).toEqual(['Now', 'Coming up', 'Food', 'Feelings', 'Morning', 'Campfire', 'Brief', 'To-do', 'Week']);
    expect(day(false)).toEqual(['Now', 'Coming up', 'Food', 'Feelings', 'Campfire', 'Brief', 'To-do', 'Week']);
  });

  it('finds the current screen for deep paths', () => {
    expect(screenOf('/cards/review', true)?.screen.label).toBe('Cards');
    expect(screenOf('/trackers/abc', true)?.screen.label).toBe('Trackers');
    expect(screenOf('/vault', true)).toBeUndefined();
  });
});
