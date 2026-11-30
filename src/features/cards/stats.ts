/** Counting cards: per deck and in all, for the tile, the screens and the part. Pure. */
import type { Card } from '@/data/types';
import { addDays, daysBetween, fromDayKey } from '@/lib/dates';
import { isNew, reviewMinutes } from '@/lib/study/srs';

export interface DeckStat {
  deck: string;
  /** Cards in the deck, suspended ones included. */
  total: number;
  /** Due today or earlier, not suspended. */
  due: number;
  /** Never learned yet, not suspended. */
  fresh: number;
  suspended: number;
  lapses: number;
  /** Cards last reviewed in the 7 days ending today, and how many of those were recalled that time. */
  reviewed7: number;
  recalled7: number;
}

export function isDue(c: Card, today: string): boolean {
  return !c.suspended && c.due <= today;
}

/** True when the card's last review was a recall (not "again"). */
function recalledLast(c: Card): boolean {
  return c.lastGrade ? c.lastGrade !== 'again' : c.reps > 0;
}

/** One row per deck, the most due first, then the biggest, then by name. */
export function deckStats(cards: readonly Card[], today: string): DeckStat[] {
  const from = addDays(today, -6);
  const by = new Map<string, DeckStat>();
  for (const c of cards) {
    const s = by.get(c.deck) ?? { deck: c.deck, total: 0, due: 0, fresh: 0, suspended: 0, lapses: 0, reviewed7: 0, recalled7: 0 };
    s.total += 1;
    if (c.suspended) s.suspended += 1;
    else {
      if (c.due <= today) s.due += 1;
      if (isNew(c)) s.fresh += 1;
    }
    s.lapses += Math.max(0, c.lapses || 0);
    if (c.lastReviewed && c.lastReviewed >= from && c.lastReviewed <= today) {
      s.reviewed7 += 1;
      if (recalledLast(c)) s.recalled7 += 1;
    }
    by.set(c.deck, s);
  }
  return [...by.values()].sort((a, b) => b.due - a.due || b.total - a.total || a.deck.localeCompare(b.deck));
}

export interface DueSummary {
  due: number;
  minutes: number;
  /** The next day after today with cards due, and how many. */
  next?: { date: string; count: number };
}

export function dueSummary(cards: readonly Card[], today: string): DueSummary {
  let due = 0;
  let next: { date: string; count: number } | undefined;
  for (const c of cards) {
    if (c.suspended) continue;
    if (c.due <= today) due += 1;
    else if (!next || c.due < next.date) next = { date: c.due, count: 1 };
    else if (c.due === next.date) next.count += 1;
  }
  return { due, minutes: reviewMinutes(due), next };
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 'Fri 28 Nov' */
export function dayShort(key: string): string {
  const d = fromDayKey(key);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** 'today', 'tomorrow', 'in 5 days', 'on Fri 28 Nov' (past days read 'today': they are due now). */
export function dueWords(date: string, today: string): string {
  const n = daysBetween(today, date);
  if (n <= 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n < 7) return `in ${n} days`;
  return `on ${dayShort(date)}`;
}

/** "8 due, about 2 minutes" or "Nothing due. Next: 3 tomorrow." */
export function dueLine(s: DueSummary, today: string): string {
  if (s.due) return `${s.due} due, about ${s.minutes} minute${s.minutes === 1 ? '' : 's'}`;
  if (s.next) return `Nothing due. Next: ${s.next.count} ${dueWords(s.next.date, today)}.`;
  return 'Nothing due.';
}

/** "6 of 8 recalled" or "none reviewed" for the last 7 days. */
export function recallWords(recalled: number, reviewed: number): string {
  return reviewed ? `${recalled} of ${reviewed} recalled` : 'none reviewed';
}

export function cardsWord(n: number): string {
  return `${n} card${n === 1 ? '' : 's'}`;
}
