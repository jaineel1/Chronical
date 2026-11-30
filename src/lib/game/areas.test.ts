import { describe, expect, it } from 'vitest';
import { SUBSTATS, type Goal, type Pillar, type Routine, type WebNode } from '@/data/types';
import { AREAS, AREA_IDS, areaFacts, areaOf, areaOfName, areasSet, coverage, derivedArea, notNow } from './areas';

const base = { id: 'x', createdAt: '', updatedAt: '' };
const goal = (id: string, pillar: Pillar, extra: Partial<Goal> = {}): Goal => ({ ...base, id, pillar, title: id, why: '', status: 'active', ...extra });
const routine = (id: string, pillar: Pillar, subStat: string, extra: Partial<Routine> = {}): Routine => ({
  ...base,
  id,
  name: id,
  pillar,
  subStat,
  weight: 2,
  days: [],
  upside: '',
  cost: '',
  streak: 0,
  shields: 1,
  archived: false,
  sortOrder: 0,
  ...extra,
});

describe('areas', () => {
  it('has eleven, each with a label and a scope', () => {
    expect(AREAS.map((a) => a.id)).toEqual([...AREA_IDS]);
    expect(AREAS).toHaveLength(11);
    for (const a of AREAS) expect(a.label && a.scope).toBeTruthy();
  });

  it('derives an area for every pillar and sub-stat', () => {
    const want: Record<Pillar, Record<string, string>> = {
      BODY: { Strength: 'body', Endurance: 'body', Recovery: 'body', Nutrition: 'body' },
      SKIN: { Routine: 'looks', Protection: 'looks', Progress: 'looks', Grooming: 'looks' },
      MIND: { Calm: 'mind', Connection: 'people', Learning: 'learning', Reflection: 'mind' },
      WORK: { Focus: 'work', Output: 'work', Craft: 'work', Academics: 'learning' },
      DOPAMINE: { Attention: 'attention', Restraint: 'attention', Presence: 'fun', Joy: 'fun' },
    };
    for (const p of Object.keys(SUBSTATS) as Pillar[]) {
      for (const s of SUBSTATS[p]) expect(`${p}/${s} ${derivedArea(p, s)}`).toBe(`${p}/${s} ${want[p][s]}`);
    }
    // A goal has no sub-stat: its pillar's main area.
    expect([derivedArea('MIND'), derivedArea('WORK'), derivedArea('DOPAMINE')]).toEqual(['mind', 'work', 'attention']);
  });

  it('lets a stored area win, and ignores one that is not an area', () => {
    expect(areaOf(routine('r', 'WORK', 'Focus', { area: 'money' }))).toBe('money');
    expect(areaOf(goal('g', 'MIND', { area: 'direction' }))).toBe('direction');
    expect(areaOf(goal('g', 'BODY', { area: 'nope' as never }))).toBe('body');
  });

  it('reads an area by id or label', () => {
    expect([areaOfName('Money'), areaOfName(' people '), areaOfName('home'), areaOfName('cash')]).toEqual(['money', 'people', 'home', undefined]);
  });

  it('counts active goals and unarchived routines only', () => {
    const rows = coverage(
      [goal('g1', 'WORK', { area: 'money' }), goal('g2', 'WORK', { status: 'paused' }), goal('g3', 'BODY', { status: 'done' })],
      [routine('r1', 'BODY', 'Strength'), routine('r2', 'MIND', 'Connection', { archived: true }), routine('r3', 'DOPAMINE', 'Joy')],
    );
    const by = Object.fromEntries(rows.map((r) => [r.area.id, `${r.goals.map((g) => g.id).join()}|${r.routines.map((x) => x.id).join()}`]));
    expect(by).toMatchObject({ money: 'g1|', body: '|r1', fun: '|r3', people: '|', work: '|' });
    expect(areasSet(rows)).toBe(3);
  });

  it('keeps "not now" for two weeks from the Life areas topic', () => {
    const node = (label: string, facts: { date: string; text: string }[]): WebNode =>
      ({ ...base, type: 'topic', label, summaryMd: '', facts, firstSeen: '', lastSeen: '', mentions: 1, importance: 2 }) as WebNode;
    const nodes = [
      node('Life areas', [
        { date: '2026-11-20', text: 'Not now: Money.' },
        { date: '2026-11-01', text: 'Not now: Home.' },
        { date: '2026-11-21', text: 'Wants to work on People soon.' },
      ]),
      node('Other', [{ date: '2026-11-22', text: 'Not now: Fun.' }]),
    ];
    const m = notNow(nodes, '2026-11-26');
    expect([...m.entries()]).toEqual([['money', '2026-12-04']]);
    expect(areaFacts(nodes, 'people').map((f) => f.text)).toEqual(['Wants to work on People soon.']);
  });
});
