import { describe, expect, it } from 'vitest';
import type { GuidePick } from '@/data/types';
import { GUIDE_AREA_CHARS, GUIDE_MAX_PICKS, GUIDE_OVERALL_CHARS, capPicks, hasGuide, mergeGuide, nextMoves, picksByKind, setPickStatus } from './guide';

const T1 = '2026-11-20T10:00:00.000Z';
const T2 = '2026-11-25T10:00:00.000Z';
let n = 0;
const id = () => `p${++n}`;

describe('mergeGuide', () => {
  it('writes a first read', () => {
    const m = mergeGuide(undefined, { overall: 'Steady.', areas: [{ area: 'money', state: '2 clients', next: 'Pitch a third' }], picks: [{ kind: 'book', title: 'Atomic Habits', by: 'James Clear', why: 'Gym streak broke twice' }] }, T1, id);
    expect(m.guide.overall).toBe('Steady.');
    expect(m.guide.at).toBe(T1);
    expect(m.areas).toEqual(['money']);
    expect(m.added.map((p) => [p.title, p.by, p.status])).toEqual([['Atomic Habits', 'James Clear', 'new']]);
    expect(hasGuide(m.guide)).toBe(true);
    expect(hasGuide(undefined)).toBe(false);
  });

  it('replaces per area, keeps a missing half, and moves updated areas to the front', () => {
    const a = mergeGuide(undefined, { areas: [{ area: 'body', state: '82 kg', next: 'Squat 3x5' }, { area: 'money', state: '2 clients', next: 'Pitch' }] }, T1, id).guide;
    const b = mergeGuide(a, { areas: [{ area: 'money', next: 'Raise prices' }] }, T2, id).guide;
    expect(b.areas.map((x) => x.area)).toEqual(['money', 'body']);
    expect(b.areas[0]).toMatchObject({ state: '2 clients', next: 'Raise prices', at: T2 });
    expect(b.areas[1]).toMatchObject({ state: '82 kg', at: T1 });
    expect(b.overall).toBe('');
  });

  it('caps overall, state and next', () => {
    const long = 'word '.repeat(300);
    const g = mergeGuide(undefined, { overall: long, areas: [{ area: 'mind', state: long, next: long }] }, T1, id).guide;
    expect(g.overall.length).toBeLessThanOrEqual(GUIDE_OVERALL_CHARS);
    expect(g.overall.endsWith('...')).toBe(true);
    expect(g.areas[0]!.state.length).toBeLessThanOrEqual(GUIDE_AREA_CHARS);
    expect(g.areas[0]!.next.length).toBeLessThanOrEqual(GUIDE_AREA_CHARS);
  });

  it('never adds a twin, and never re-adds a dismissed pick', () => {
    const a = mergeGuide(undefined, { picks: [{ kind: 'book', title: 'Deep Work', why: 'Focus' }] }, T1, id);
    const twin = mergeGuide(a.guide, { picks: [{ kind: 'book', title: ' deep work ', why: 'Again' }, { kind: 'tool', title: 'Deep Work', why: 'Other kind' }] }, T2, id);
    expect(twin.added.map((p) => p.kind)).toEqual(['tool']);
    expect(twin.skipped[0]).toMatch(/already a pick/);
    const dropped = mergeGuide(a.guide, { dropPicks: ['Deep work'] }, T2, id);
    expect(dropped.dismissed.map((p) => p.title)).toEqual(['Deep Work']);
    const again = mergeGuide(dropped.guide, { picks: [{ kind: 'book', title: 'Deep Work', why: 'Now' }] }, T2, id);
    expect(again.added).toEqual([]);
    expect(again.skipped[0]).toMatch(/dismissed/);
    expect(mergeGuide(a.guide, { dropPicks: ['Nope'] }, T2, id).skipped[0]).toMatch(/no pick/);
  });

  it('keeps at most 40 picks, dropping the oldest dismissed first', () => {
    const picks: GuidePick[] = Array.from({ length: GUIDE_MAX_PICKS + 2 }, (_, i) => ({
      id: `x${i}`,
      kind: 'other',
      title: `Pick ${i}`,
      why: 'w',
      addedAt: `2026-01-${String(i + 1).padStart(2, '0')}`,
      status: i === 5 || i === 9 ? 'dismissed' : i === 0 ? 'kept' : 'new',
    }));
    const kept = capPicks(picks);
    expect(kept).toHaveLength(GUIDE_MAX_PICKS);
    expect(kept.some((p) => p.id === 'x5' || p.id === 'x9')).toBe(false);
    const more = capPicks([...kept, { ...picks[1]!, id: 'y', addedAt: '2027-01-01', title: 'New' }]);
    expect(more.some((p) => p.id === 'x0')).toBe(true); // kept goes last
    expect(more.some((p) => p.id === 'x1')).toBe(false); // the oldest new
  });
});

describe('reading the read', () => {
  const g = mergeGuide(
    undefined,
    {
      areas: [
        { area: 'work', state: 's', next: 'Ship the site' },
        { area: 'body', state: 's', next: 'Sleep by 23:30' },
        { area: 'mind', state: 'only a state' },
        { area: 'money', state: 's', next: 'Invoice Carecay' },
      ],
      picks: [
        { kind: 'book', title: 'B', why: 'w' },
        { kind: 'habit', title: 'H', why: 'w' },
      ],
    },
    T1,
    id,
  ).guide;

  it('nextMoves takes the first n with a next move, in order', () => {
    expect(nextMoves(g, 3).map((m) => `${m.label}: ${m.next}`)).toEqual(['Work: Ship the site', 'Body: Sleep by 23:30', 'Money: Invoice Carecay']);
    expect(nextMoves(undefined, 3)).toEqual([]);
  });

  it('groups picks by kind and hides dismissed ones', () => {
    const habit = g.picks.find((p) => p.kind === 'habit')!;
    const d = setPickStatus(g, habit.id, 'dismissed');
    expect(picksByKind(g).map((x) => x.kind)).toEqual(['book', 'habit']);
    expect(picksByKind(d).map((x) => x.kind)).toEqual(['book']);
    expect(setPickStatus(g, 'nope', 'kept')).toBe(g);
  });
});
