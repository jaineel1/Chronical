/**
 * Life areas: the parts of a life the game covers, wider than the five pillars. A goal or routine keeps
 * an optional `area`; without one its area comes from its pillar and sub-stat. Money, home and direction
 * have no pillar, so they only ever come from the stored field. Pure.
 */
import { AREA_IDS, type AreaId, type Goal, type Pillar, type Routine, type WebNode } from '@/data/types';
import { addDays } from '@/lib/dates';

export { AREA_IDS, type AreaId };

export interface Area {
  id: AreaId;
  label: string;
  /** One line of what it holds. */
  scope: string;
}

export const AREAS: readonly Area[] = [
  { id: 'body', label: 'Body', scope: 'training, sleep, food' },
  { id: 'looks', label: 'Looks', scope: 'skin, grooming, style' },
  { id: 'mind', label: 'Mind', scope: 'calm, reflection' },
  { id: 'learning', label: 'Learning', scope: 'books, skills, college' },
  { id: 'work', label: 'Work', scope: 'business, clients, career' },
  { id: 'money', label: 'Money', scope: 'earning, spending, saving, investing' },
  { id: 'people', label: 'People', scope: 'family, partner, friends, network' },
  { id: 'fun', label: 'Fun', scope: 'rest, play, travel' },
  { id: 'attention', label: 'Attention', scope: 'phone, focus, restraint' },
  { id: 'home', label: 'Home', scope: 'admin, errands, the space he lives in' },
  { id: 'direction', label: 'Direction', scope: 'purpose, the next one to five years' },
];

const BY_ID = new Map(AREAS.map((a) => [a.id, a]));

export function areaById(id: AreaId): Area {
  return BY_ID.get(id)!;
}

export function isAreaId(v: unknown): v is AreaId {
  return typeof v === 'string' && (AREA_IDS as readonly string[]).includes(v);
}

/** An area by its id or its label, any case ("Money", "money", " people "). */
export function areaOfName(v: unknown): AreaId | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toLowerCase();
  return AREAS.find((a) => a.id === s || a.label.toLowerCase() === s)?.id;
}

/** The area a pillar and sub-stat give, without a stored one. A goal has no sub-stat. */
export function derivedArea(pillar: Pillar, subStat?: string): AreaId {
  switch (pillar) {
    case 'BODY':
      return 'body';
    case 'SKIN':
      return 'looks';
    case 'MIND':
      return subStat === 'Learning' ? 'learning' : subStat === 'Connection' ? 'people' : 'mind';
    case 'WORK':
      return subStat === 'Academics' ? 'learning' : 'work';
    case 'DOPAMINE':
      return subStat === 'Joy' || subStat === 'Presence' ? 'fun' : 'attention';
  }
}

/** The stored area, or the one its pillar and sub-stat give. A stored value that is not an area is ignored. */
export function areaOf(row: { pillar: Pillar; subStat?: string; area?: AreaId }): AreaId {
  return isAreaId(row.area) ? row.area : derivedArea(row.pillar, row.subStat);
}

export interface AreaCoverage {
  area: Area;
  goals: Goal[];
  routines: Routine[];
}

/** Per area, in AREAS order: its active goals and its unarchived routines. */
export function coverage(goals: readonly Goal[], routines: readonly Routine[]): AreaCoverage[] {
  const out = new Map<AreaId, AreaCoverage>(AREAS.map((a) => [a.id, { area: a, goals: [], routines: [] }]));
  for (const g of goals) if (g.status === 'active') out.get(areaOf(g))!.goals.push(g);
  for (const r of routines) if (!r.archived) out.get(areaOf(r))!.routines.push(r);
  return [...out.values()];
}

/** How many areas have a goal or a routine. */
export function areasSet(rows: readonly AreaCoverage[]): number {
  return rows.filter((r) => r.goals.length || r.routines.length).length;
}

/** The mind-web topic where "not now" for an area is kept. */
export const AREAS_TOPIC = 'Life areas';
/** Days an area said "not now" to stays out of the talk. */
export const NOT_NOW_DAYS = 14;

function mentions(text: string, a: Area): boolean {
  return new RegExp(`\\b${a.label}\\b`, 'i').test(text);
}

/**
 * Areas he said "not now" to within the last NOT_NOW_DAYS, with the day they may come up again: facts on
 * the "Life areas" topic that say "not now" and name the area. The newest such fact per area counts.
 */
export function notNow(nodes: readonly WebNode[], today: string): Map<AreaId, string> {
  const out = new Map<AreaId, string>();
  const topic = nodes.filter((n) => n.label.trim().toLowerCase() === AREAS_TOPIC.toLowerCase());
  const since = addDays(today, -NOT_NOW_DAYS);
  for (const f of topic.flatMap((n) => n.facts)) {
    if (!/not now/i.test(f.text) || f.date <= since || f.date > today) continue;
    for (const a of AREAS) {
      if (!mentions(f.text, a)) continue;
      const until = addDays(f.date, NOT_NOW_DAYS);
      if (!out.has(a.id) || out.get(a.id)! < until) out.set(a.id, until);
    }
  }
  return out;
}

/** Facts in the mind web that name an area by its label, newest first. */
export function areaFacts(nodes: readonly WebNode[], id: AreaId, refIds: ReadonlySet<string> = new Set()): { label: string; date: string; text: string }[] {
  const a = areaById(id);
  return nodes
    .flatMap((n) => n.facts.filter((f) => (n.refId && refIds.has(n.refId)) || mentions(f.text, a)).map((f) => ({ label: n.label, date: f.date, text: f.text })))
    .sort((x, y) => y.date.localeCompare(x.date));
}
