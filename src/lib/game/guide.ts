/**
 * Claude's read of the player's life: an overall read, where each life area stands with its one next
 * move, and specific recommendations ("picks"). Claude writes it with the console's `remember` tool and
 * reads it back in every console prompt, so its conclusions accumulate. Pure.
 */
import { GUIDE_PICK_KINDS, type AreaId, type Guide, type GuideArea, type GuidePick, type GuidePickKind, type GuidePickStatus } from '@/data/types';
import { AREAS, areaById } from './areas';

export { GUIDE_PICK_KINDS, type Guide, type GuideArea, type GuidePick, type GuidePickKind, type GuidePickStatus };

export const GUIDE_OVERALL_CHARS = 600;
export const GUIDE_AREA_CHARS = 280;
export const GUIDE_PICK_TITLE_CHARS = 120;
export const GUIDE_PICK_BY_CHARS = 80;
export const GUIDE_PICK_WHY_CHARS = 280;
export const GUIDE_MAX_PICKS = 40;

export const PICK_KIND_LABEL: Record<GuidePickKind, string> = {
  book: 'Books',
  supplement: 'Supplements',
  training: 'Training',
  study: 'Studying',
  earning: 'Earning',
  habit: 'Habits',
  tool: 'Tools',
  other: 'Other',
};

export function isPickKind(v: unknown): v is GuidePickKind {
  return typeof v === 'string' && (GUIDE_PICK_KINDS as readonly string[]).includes(v);
}

/** Text cut to `max` characters at a word, with "..." when it was cut. */
export function capText(text: string, max: number): string {
  const s = text.trim().replace(/\s+/g, ' ');
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 3);
  const at = cut.lastIndexOf(' ');
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).trimEnd()}...`;
}

/** The key two picks share when they are the same recommendation. */
export function pickKey(kind: GuidePickKind, title: string): string {
  return `${kind}|${title.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}`;
}

function sameTitle(a: string, b: string): boolean {
  return pickKey('other', a) === pickKey('other', b);
}

export interface GuideUpdate {
  overall?: string;
  /** Most important first. A missing state or next keeps the one stored. */
  areas?: { area: AreaId; state?: string; next?: string }[];
  picks?: { kind: GuidePickKind; title: string; by?: string; why: string; area?: AreaId }[];
  /** Titles of picks to mark dismissed. */
  dropPicks?: string[];
}

export interface GuideMerge {
  guide: Guide;
  /** Areas whose state or next was written, in the order given. */
  areas: AreaId[];
  overall: boolean;
  added: GuidePick[];
  dismissed: GuidePick[];
  /** Picks and drops that were not taken, with the reason. */
  skipped: string[];
}

/** An empty read, as a starting point. */
export function emptyGuide(at: string): Guide {
  return { overall: '', areas: [], picks: [], at };
}

/** At most GUIDE_MAX_PICKS: the oldest dismissed go first, then the oldest new, then the oldest kept. */
export function capPicks(picks: readonly GuidePick[]): GuidePick[] {
  const over = picks.length - GUIDE_MAX_PICKS;
  if (over <= 0) return [...picks];
  const rank: Record<GuidePickStatus, number> = { dismissed: 0, new: 1, kept: 2 };
  const drop = new Set(
    [...picks]
      .sort((a, b) => rank[a.status] - rank[b.status] || a.addedAt.localeCompare(b.addedAt))
      .slice(0, over)
      .map((p) => p.id),
  );
  return picks.filter((p) => !drop.has(p.id));
}

/**
 * Merge an update into the stored read. Areas are replaced one by one and move to the front in the order
 * given; a pick is added unless one of the same kind and title exists (a dismissed one is never re-added);
 * a drop marks a pick dismissed. Everything is capped.
 */
export function mergeGuide(current: Guide | undefined, update: GuideUpdate, at: string, newId: () => string): GuideMerge {
  const base = current ?? emptyGuide(at);
  const skipped: string[] = [];
  const overallText = update.overall?.trim() ? capText(update.overall, GUIDE_OVERALL_CHARS) : undefined;

  const written: GuideArea[] = [];
  for (const u of update.areas ?? []) {
    const old = written.find((a) => a.area === u.area) ?? base.areas.find((a) => a.area === u.area);
    const state = u.state?.trim() ? capText(u.state, GUIDE_AREA_CHARS) : old?.state ?? '';
    const next = u.next?.trim() ? capText(u.next, GUIDE_AREA_CHARS) : old?.next ?? '';
    if (!state && !next) {
      skipped.push(`${areaById(u.area).label}: a state or a next move is needed.`);
      continue;
    }
    const row = { area: u.area, state, next, at };
    const i = written.findIndex((a) => a.area === u.area);
    if (i >= 0) written[i] = row;
    else written.push(row);
  }
  const areas = [...written, ...base.areas.filter((a) => !written.some((w) => w.area === a.area))];

  let picks = [...base.picks];
  const added: GuidePick[] = [];
  for (const p of update.picks ?? []) {
    const title = capText(p.title, GUIDE_PICK_TITLE_CHARS);
    const why = capText(p.why, GUIDE_PICK_WHY_CHARS);
    if (!title || !why) {
      skipped.push('A pick needs a title and why.');
      continue;
    }
    const twin = picks.find((x) => pickKey(x.kind, x.title) === pickKey(p.kind, title));
    if (twin) {
      skipped.push(twin.status === 'dismissed' ? `"${twin.title}" was dismissed; it is not made again.` : `"${twin.title}" is already a pick.`);
      continue;
    }
    const by = p.by?.trim() ? capText(p.by, GUIDE_PICK_BY_CHARS) : undefined;
    const pick: GuidePick = { id: newId(), kind: p.kind, title, ...(by ? { by } : {}), why, ...(p.area ? { area: p.area } : {}), addedAt: at, status: 'new' };
    picks.push(pick);
    added.push(pick);
  }

  const dismissed: GuidePick[] = [];
  for (const t of update.dropPicks ?? []) {
    const i = picks.findIndex((x) => sameTitle(x.title, t) && x.status !== 'dismissed');
    if (i < 0) {
      if (!picks.some((x) => sameTitle(x.title, t))) skipped.push(`There is no pick "${t}".`);
      continue;
    }
    const p: GuidePick = { ...picks[i]!, status: 'dismissed' };
    picks[i] = p;
    dismissed.push(p);
  }
  picks = capPicks(picks);

  const changed = overallText !== undefined || written.length > 0 || added.length > 0 || dismissed.length > 0;
  return {
    guide: { overall: overallText ?? base.overall, areas, picks, at: changed ? at : base.at },
    areas: written.map((a) => a.area),
    overall: overallText !== undefined,
    added: added.filter((a) => picks.includes(a)),
    dismissed,
    skipped,
  };
}

/** A pick's status set by the player (Keep, Dismiss). Unknown ids leave the read as it is. */
export function setPickStatus(guide: Guide, id: string, status: GuidePickStatus): Guide {
  if (!guide.picks.some((p) => p.id === id)) return guide;
  return { ...guide, picks: guide.picks.map((p) => (p.id === id ? { ...p, status } : p)) };
}

export interface NextMove {
  area: AreaId;
  label: string;
  next: string;
}

/** The first `n` next moves, most important first, as Claude ordered them. */
export function nextMoves(guide: Guide | undefined, n: number): NextMove[] {
  if (!guide) return [];
  return guide.areas
    .filter((a) => a.next.trim())
    .slice(0, n)
    .map((a) => ({ area: a.area, label: areaById(a.area).label, next: a.next }));
}

/** Every life area in the game's order, with its entry when the read has one. */
export function guideAreas(guide: Guide | undefined): { area: AreaId; label: string; entry?: GuideArea }[] {
  return AREAS.map((a) => ({ area: a.id, label: a.label, entry: guide?.areas.find((x) => x.area === a.id) }));
}

/** The picks grouped by kind, in the kinds' order; dismissed picks only when asked for. */
export function picksByKind(guide: Guide | undefined, withDismissed = false): { kind: GuidePickKind; label: string; picks: GuidePick[] }[] {
  const picks = (guide?.picks ?? []).filter((p) => withDismissed || p.status !== 'dismissed');
  return GUIDE_PICK_KINDS.map((kind) => ({ kind, label: PICK_KIND_LABEL[kind], picks: picks.filter((p) => p.kind === kind) })).filter((g) => g.picks.length);
}

/** True when the read holds anything at all. */
export function hasGuide(guide: Guide | undefined): guide is Guide {
  return !!guide && (!!guide.overall.trim() || guide.areas.length > 0 || guide.picks.length > 0);
}
