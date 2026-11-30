/** Review cards. Scheduling (what a grade does to `due`, `interval` and `ease`) lives in pure code, not here. */
import { db } from './db';
import { dayLogRepo, stamp } from './repo';
import type { Card, CardGrade, DayLog } from './types';
import { addDays, nowIso } from '@/lib/dates';
import { schedule } from '@/lib/study/srs';

export const CARD_DECK_CHARS = 48;
export const CARD_SIDE_CHARS = 600;
export const CARD_START_EASE = 2.5;
export const DEFAULT_DECK = 'General';

export interface CardDraft {
  deck?: string;
  front: string;
  back: string;
  from?: Card['from'];
}

export type CardCounts = NonNullable<DayLog['cardsReviewed']>;
export const NO_COUNTS: CardCounts = { again: 0, hard: 0, good: 0, easy: 0 };

/** A deck name as stored: trimmed, single spaces, at most CARD_DECK_CHARS, the default when empty. */
export function deckName(name: string | undefined): string {
  return (name?.trim().replace(/\s+/g, ' ') || DEFAULT_DECK).slice(0, CARD_DECK_CHARS);
}

function countsOf(c: DayLog['cardsReviewed']): CardCounts {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  return { again: n(c?.again), hard: n(c?.hard), good: n(c?.good), easy: n(c?.easy) };
}

function sideKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

export const cardRepo = {
  list(): Promise<Card[]> {
    return db.cards.toArray();
  },
  get(id: string): Promise<Card | undefined> {
    return db.cards.get(id);
  },
  /** Cards to review on `date`: due that day or earlier and not suspended, the longest overdue first. */
  async due(date: string): Promise<Card[]> {
    const rows = await db.cards.where('due').belowOrEqual(date).toArray();
    return rows.filter((c) => !c.suspended).sort((a, b) => a.due.localeCompare(b.due) || a.createdAt.localeCompare(b.createdAt));
  },
  /**
   * Add cards, due on `today`. A card whose question is already in the same deck is skipped, so asking
   * for the same cards twice does not double them. Returns what was added and what was skipped.
   */
  async addMany(drafts: readonly CardDraft[], today: string): Promise<{ added: Card[]; skipped: CardDraft[] }> {
    return db.transaction('rw', db.cards, async () => {
      const seen = new Set((await db.cards.toArray()).map((c) => `${sideKey(c.deck)}\n${sideKey(c.front)}`));
      const added: Card[] = [];
      const skipped: CardDraft[] = [];
      for (const d of drafts) {
        const deck = deckName(d.deck);
        const front = d.front.trim().slice(0, CARD_SIDE_CHARS);
        const back = d.back.trim().slice(0, CARD_SIDE_CHARS);
        const key = `${sideKey(deck)}\n${sideKey(front)}`;
        if (!front || !back || seen.has(key)) {
          skipped.push(d);
          continue;
        }
        seen.add(key);
        const card = stamp<Card>({ deck, front, back, due: today, interval: 0, ease: CARD_START_EASE, reps: 0, lapses: 0, from: d.from });
        await db.cards.put(card);
        added.push(card);
      }
      return { added, skipped };
    });
  },
  /** Store a card as given (after a review, or an edit), with a fresh `updatedAt`. */
  async put(card: Card): Promise<Card> {
    const next: Card = { ...card, updatedAt: nowIso() };
    await db.cards.put(next);
    return next;
  },
  async remove(id: string): Promise<void> {
    await db.cards.delete(id);
  },
  /** The cards of one deck (exact stored name). */
  inDeck(deck: string): Promise<Card[]> {
    return db.cards.where('deck').equals(deck).toArray();
  },
  /** Deck names in use, sorted. */
  async decks(): Promise<string[]> {
    return (await db.cards.orderBy('deck').uniqueKeys()).map(String).sort((a, b) => a.localeCompare(b));
  },
  /**
   * Grade a card on `today`: the card gets its next schedule and the day's counter goes up by one, in
   * one transaction, so either both are written or neither is. Returns the card as stored.
   */
  async grade(id: string, grade: CardGrade, today: string): Promise<Card | undefined> {
    return db.transaction('rw', db.cards, db.dayLogs, async () => {
      const card = await db.cards.get(id);
      if (!card) return undefined;
      const next: Card = { ...schedule(card, grade, today), lastGrade: grade, updatedAt: nowIso() };
      await db.cards.put(next);
      const log = await dayLogRepo.ensure(today);
      const counts = countsOf(log.cardsReviewed);
      counts[grade] += 1;
      await dayLogRepo.update(today, { cardsReviewed: counts });
      return next;
    });
  },
  /** Graded counts summed over the `days` days ending on `today`. */
  async reviewedSince(today: string, days = 7): Promise<CardCounts> {
    const from = addDays(today, -(days - 1));
    const logs = await db.dayLogs.where('date').between(from, today, true, true).toArray();
    const sum = { ...NO_COUNTS };
    for (const l of logs) {
      const c = countsOf(l.cardsReviewed);
      sum.again += c.again;
      sum.hard += c.hard;
      sum.good += c.good;
      sum.easy += c.easy;
    }
    return sum;
  },
};
