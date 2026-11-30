/**
 * The review schedule: a small SM-2 variant. Pure and deterministic: the same card, grade and day
 * always give the same result.
 *
 * A new card (never reviewed, interval 0): again keeps it due today, hard 1 day, good 2, easy 4.
 * A seen card: again resets the interval to 1 day (ease -0.2, a lapse, reps back to 0); hard grows
 * the interval by 1.2 (ease -0.15); good by the ease; easy by the ease and 1.3 (ease +0.15).
 * A card reviewed late gets credit for the days it was still remembered past its due day: all of them
 * for easy, half for good, a quarter for hard. Intervals are whole days from 1 to 365, and each better
 * grade gives at least one day more than the one before it.
 */
import type { Card, CardGrade } from '@/data/types';
import { addDays, daysBetween } from '@/lib/dates';

export { CARD_GRADES, type CardGrade } from '@/data/types';

export const EASE_MIN = 1.3;
export const EASE_MAX = 3;
export const INTERVAL_MAX = 365;
export const NEW_INTERVALS: Record<CardGrade, number> = { again: 0, hard: 1, good: 2, easy: 4 };
const HARD_GROWTH = 1.2;
const EASY_BONUS = 1.3;

/** The part of a card the schedule reads and writes. */
export type SrsState = Pick<Card, 'due' | 'interval' | 'ease' | 'reps' | 'lapses' | 'lastReviewed'>;

/** True for a card that has not been learned yet (never past "again"). */
export function isNew(card: Pick<Card, 'interval'>): boolean {
  return !(card.interval > 0);
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const clampEase = (n: number) => round2(Math.min(EASE_MAX, Math.max(EASE_MIN, n)));
const clampDays = (n: number) => Math.min(INTERVAL_MAX, Math.max(1, Math.round(n)));

/** The four intervals in days for a seen card, before they are written. */
function seenIntervals(card: SrsState, today: string): Record<CardGrade, number> {
  const ease = clampEase(Number.isFinite(card.ease) ? card.ease : 2.5);
  const interval = clampDays(card.interval);
  const late = Math.max(0, daysBetween(card.due, today));
  const hard = Math.min(INTERVAL_MAX, Math.max(clampDays((interval + late / 4) * HARD_GROWTH), Math.min(INTERVAL_MAX, interval + 1)));
  const good = Math.min(INTERVAL_MAX, Math.max(clampDays((interval + late / 2) * ease), hard + 1));
  const easy = Math.min(INTERVAL_MAX, Math.max(clampDays((interval + late) * ease * EASY_BONUS), good + 1));
  return { again: 1, hard, good, easy };
}

/** Days until the card is next due for each grade, as the buttons show them. 0 means later today. */
export function nextIntervals(card: SrsState, today: string): Record<CardGrade, number> {
  return isNew(card) ? { ...NEW_INTERVALS } : seenIntervals(card, today);
}

/** The card's schedule after grading it on `today`. */
export function schedule<T extends SrsState>(card: T, grade: CardGrade, today: string): T {
  const ease = clampEase(Number.isFinite(card.ease) ? card.ease : 2.5);
  const reps = Math.max(0, card.reps || 0);
  const lapses = Math.max(0, card.lapses || 0);
  if (isNew(card)) {
    const interval = NEW_INTERVALS[grade];
    return { ...card, due: addDays(today, interval), interval, ease, reps: grade === 'again' ? 0 : reps + 1, lapses, lastReviewed: today };
  }
  const interval = seenIntervals(card, today)[grade];
  const nextEase = grade === 'again' ? ease - 0.2 : grade === 'hard' ? ease - 0.15 : grade === 'easy' ? ease + 0.15 : ease;
  return {
    ...card,
    due: addDays(today, interval),
    interval,
    ease: clampEase(nextEase),
    reps: grade === 'again' ? 0 : reps + 1,
    lapses: grade === 'again' ? lapses + 1 : lapses,
    lastReviewed: today,
  };
}

/** "today", "1 d", "15 d", "3 mo", "1 y": what a grade button shows under it. */
export function intervalLabel(days: number): string {
  if (days <= 0) return 'today';
  if (days < 60) return `${days} d`;
  if (days < 365) return `${Math.round(days / 30)} mo`;
  return `${Math.round((days / 365) * 10) / 10} y`;
}

/** Recall share of a day's counts: (hard + good + easy) / all; undefined with none reviewed. */
export function recallOf(c: { again: number; hard: number; good: number; easy: number } | undefined): { recalled: number; reviewed: number } {
  if (!c) return { recalled: 0, reviewed: 0 };
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  const recalled = n(c.hard) + n(c.good) + n(c.easy);
  return { recalled, reviewed: recalled + n(c.again) };
}

/** Minutes a review of `count` cards takes, at 12 seconds a card, rounded up to a whole minute. */
export function reviewMinutes(count: number): number {
  return count > 0 ? Math.ceil((count * 12) / 60) : 0;
}
