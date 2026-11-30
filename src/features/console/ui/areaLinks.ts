/**
 * What the newer shelves hold for each life area: trackers, notebook pages and the next dated item,
 * each with where it opens. Pure. These do not count toward "N of 11 set", which stays goals and
 * routines (`areasSet` in `src/lib/game/areas.ts`).
 */
import type { AreaId, DatedItem, Page, Tracker } from '@/data/types';
import { byWhen, isOpen } from '@/data/datedRepo';
import { daysBetween } from '@/lib/dates';

export interface AreaLink {
  key: 'trackers' | 'pages' | 'next';
  text: string;
  to: string;
  late?: boolean;
}

function plural(n: number, one: string): string {
  return `${n} ${one}${n === 1 ? '' : 's'}`;
}

function when(date: string, today: string): string {
  const d = daysBetween(today, date);
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  if (d === -1) return '1 day late';
  return d > 0 ? `in ${d} days` : `${-d} days late`;
}

function cut(text: string, max = 40): string {
  return text.length > max ? `${text.slice(0, max - 3).trimEnd()}...` : text;
}

/** Per area that holds anything: its links in the order trackers, pages, next. */
export function areaLinks(input: { trackers: readonly Tracker[]; pages: readonly Page[]; dated: readonly DatedItem[]; today: string }): Map<AreaId, AreaLink[]> {
  const out = new Map<AreaId, AreaLink[]>();
  const add = (area: AreaId | undefined, link: AreaLink) => {
    if (!area) return;
    out.set(area, [...(out.get(area) ?? []), link]);
  };
  const group = <T extends { area?: AreaId }>(rows: readonly T[]) => {
    const m = new Map<AreaId, T[]>();
    for (const r of rows) if (r.area) m.set(r.area, [...(m.get(r.area) ?? []), r]);
    return m;
  };
  for (const [area, ts] of group(input.trackers.filter((t) => !t.archivedAt)))
    add(area, { key: 'trackers', text: plural(ts.length, 'tracker'), to: ts.length === 1 ? `/trackers/${ts[0]!.id}` : '/trackers' });
  for (const [area, ps] of group(input.pages.filter((p) => !p.archivedAt)))
    add(area, { key: 'pages', text: plural(ps.length, 'page'), to: ps.length === 1 ? `/notebook/${ps[0]!.id}` : '/notebook' });
  for (const [area, items] of group(input.dated.filter(isOpen))) {
    const first = [...items].sort(byWhen)[0]!;
    const late = first.date < input.today;
    add(area, { key: 'next', text: `${late ? 'late' : 'next'}: ${cut(first.text)} ${when(first.date, input.today)}`, to: '/upcoming', late });
  }
  const order = { trackers: 0, pages: 1, next: 2 } as const;
  for (const links of out.values()) links.sort((a, b) => order[a.key] - order[b.key]);
  return out;
}
