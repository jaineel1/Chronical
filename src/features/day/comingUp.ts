/**
 * "Coming up" on the Day screen: late, today, tomorrow, this week and later, at most eight rows.
 * Pure: callers pass the dated items and the quests owed (what the home tile reads).
 */
import { isOpen } from '@/data/datedRepo';
import type { DatedItem } from '@/data/types';
import { daysBetween } from '@/lib/dates';
import type { TileRow } from '@/features/upcoming/horizon';
import type { TileQuest } from '@/features/upcoming/queries';
import { lateWords, weekdayShort, whenWords } from '@/features/upcoming/when';

export const COMING_UP_ROWS = 8;

export type GroupId = 'late' | 'today' | 'tomorrow' | 'week' | 'later';

export const GROUP_TITLE: Record<GroupId, string> = { late: 'Late', today: 'Today', tomorrow: 'Tomorrow', week: 'This week', later: 'Later' };
const ORDER: GroupId[] = ['late', 'today', 'tomorrow', 'week', 'later'];

export interface ComingRow {
  key: string;
  text: string;
  /** The pill at the right edge. */
  pill: string;
  /** A time (ember-tinted), a quiet word or how late (red). */
  tone: 'time' | 'plain' | 'late';
  done: boolean;
  ref: TileRow['ref'];
}

export interface ComingGroup {
  id: GroupId;
  title: string;
  rows: ComingRow[];
}

function groupOf(date: string, today: string): GroupId {
  const n = daysBetween(today, date);
  return n < 0 ? 'late' : n === 0 ? 'today' : n === 1 ? 'tomorrow' : n < 7 ? 'week' : 'later';
}

function itemRow(i: DatedItem, today: string): ComingRow & { group: GroupId } {
  const group = groupOf(i.date, today);
  const late = group === 'late' && isOpen(i);
  const pill =
    group === 'late' ? whenWords(i.date, today) : group === 'later' ? whenWords(i.date, today) : group === 'week' ? `${weekdayShort(i.date)}${i.time ? ` ${i.time}` : ''}` : (i.time ?? (group === 'today' ? 'Today' : 'Tomorrow'));
  return {
    group,
    key: i.id,
    text: i.text,
    pill,
    tone: late ? 'late' : i.time && group !== 'later' ? 'time' : 'plain',
    done: !!i.doneAt,
    ref: { kind: 'dated', id: i.id },
  };
}

function questRow(q: TileQuest, today: string): ComingRow & { group: GroupId } {
  const late = !!q.late && !q.done;
  return {
    group: q.late ? 'late' : 'today',
    key: `${q.date}-${q.id}`,
    text: q.text,
    pill: q.late ? lateWords(Math.max(1, daysBetween(q.date, today))) : q.label,
    tone: late ? 'late' : 'plain',
    done: q.done,
    ref: { kind: 'quest', date: q.date, id: q.id, label: q.label },
  };
}

/**
 * Items are the open ones plus any ticked today (so a tick can be undone). Within a group, items come in
 * date and clock order, then the quests; the cap is applied in group order, so Later is cut first.
 */
export function comingUp(items: readonly DatedItem[], quests: readonly TileQuest[], today: string, cap = COMING_UP_ROWS): ComingGroup[] {
  const sorted = [...items].sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '99:99').localeCompare(b.time ?? '99:99') || a.createdAt.localeCompare(b.createdAt));
  const rows = [...sorted.map((i) => itemRow(i, today)), ...quests.map((q) => questRow(q, today))];
  const out: ComingGroup[] = [];
  let left = cap;
  for (const id of ORDER) {
    const mine = rows.filter((r) => r.group === id).slice(0, Math.max(0, left));
    if (!mine.length) continue;
    left -= mine.length;
    out.push({ id, title: GROUP_TITLE[id], rows: mine.map(({ group: _g, ...r }) => r) });
  }
  return out;
}
