/**
 * "Next up" on the Day screen: the next thing on the clock, when it is, and what the button asks Claude.
 * Pure: callers pass the day's blocks, the open dated items and the clock.
 */
import { isOpen } from '@/data/datedRepo';
import type { DatedItem } from '@/data/types';
import { daysBetween, formatLongDate } from '@/lib/dates';
import { nowAndNext, parseTime, type TimelineBlock } from '@/lib/schedule/schedule';
import { dayShort, whenWords } from '@/features/upcoming/when';

/** From this minute of the day the button plans tomorrow. */
export const EVENING_MINUTE = 20 * 60;

export interface NextUpView {
  title: string;
  /** "Today 18:00 · in 2 h 10 m", "Tomorrow 10:00 · in 9 h 10 m", "Fri" for an item with no time. */
  when: string;
}

/** "in 40 m", "in 2 h", "in 9 h 10 m", "in 1 day", "in 3 days" for a number of minutes ahead. */
export function untilText(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `in ${m} m`;
  if (m < 24 * 60) return `in ${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} m` : ''}`;
  const d = Math.floor(m / (24 * 60));
  return `in ${d} ${d === 1 ? 'day' : 'days'}`;
}

/** "Today", "Tomorrow", else "Fri 5 Dec". */
function dayWord(date: string, today: string): string {
  const n = daysBetween(today, date);
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : dayShort(date);
}

export interface NextUpInput {
  /** The day in view and today. */
  date: string;
  today: string;
  /** Minutes into the game day now (`gameMinute`). */
  minute: number;
  /** The day in view's blocks. */
  timeline: readonly TimelineBlock[];
  /** Every dated item, open or not. */
  dated: readonly DatedItem[];
}

function clock(date: string, today: string, startMin: number, minute: number): string {
  const ahead = daysBetween(today, date) * 24 * 60 + startMin - minute;
  return untilText(ahead);
}

/** The next timed block of the day (breaks are gaps, not events), else the next dated item. */
export function nextUp({ date, today, minute, timeline, dated }: NextUpInput): NextUpView | undefined {
  const events = timeline.filter((b) => b.kind !== 'break');
  const isToday = date === today;
  // On a day ahead the first thing of that day; today the first block still to start.
  const block = isToday ? nowAndNext(events, minute).next : events[0];
  if (block) return { title: block.title, when: `${dayWord(date, today)} ${block.start} · ${clock(date, today, block.startMin, minute)}` };

  const open = dated.filter(isOpen);
  const item = (isToday ? open.filter((i) => i.date > today) : open.filter((i) => i.date === date)).sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '99:99').localeCompare(b.time ?? '99:99') || a.createdAt.localeCompare(b.createdAt))[0];
  if (!item) return undefined;
  const start = item.time ? parseTime(item.time) : undefined;
  if (start === undefined) return { title: item.text, when: whenWords(item.date, today) };
  return { title: item.text, when: `${whenWords(item.date, today, item.time)} · ${clock(item.date, today, start, minute)}` };
}

/** The ember button: its words and the line it sends. */
export function planAction({ date, today, minute, timeline }: Pick<NextUpInput, 'date' | 'today' | 'minute' | 'timeline'>): { label: string; line: string } {
  if (date > today) return { label: 'Plan this day with Claude', line: `Plan ${formatLongDate(date)}.` };
  const blocks = timeline.filter((b) => b.kind !== 'break');
  const over = blocks.length > 0 && blocks.every((b) => b.endMin <= minute);
  if (minute >= EVENING_MINUTE || over) return { label: 'Plan tomorrow with Claude', line: 'Plan my tomorrow.' };
  return { label: 'Plan the day with Claude', line: 'Plan my day.' };
}
