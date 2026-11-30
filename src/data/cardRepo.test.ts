import { beforeEach, describe, expect, it } from 'vitest';
import { cardRepo, deckName } from './cardRepo';
import { dayLogRepo, resetAll } from './repo';

beforeEach(async () => {
  await resetAll();
});

describe('cardRepo grading', () => {
  it('writes the card and the day counter together', async () => {
    const { added } = await cardRepo.addMany([{ deck: 'OS', front: 'Q1', back: 'A1' }, { deck: 'OS', front: 'Q2', back: 'A2' }], '2026-11-26');
    const a = await cardRepo.grade(added[0]!.id, 'good', '2026-11-26');
    expect(a).toMatchObject({ interval: 2, due: '2026-11-28', lastReviewed: '2026-11-26' });
    await cardRepo.grade(added[1]!.id, 'again', '2026-11-26');
    await cardRepo.grade(added[1]!.id, 'hard', '2026-11-26');
    expect((await dayLogRepo.get('2026-11-26'))?.cardsReviewed).toEqual({ again: 1, hard: 1, good: 1, easy: 0 });
    expect((await cardRepo.get(added[1]!.id))?.due).toBe('2026-11-27');
  });

  it('writes nothing for a card that is gone', async () => {
    expect(await cardRepo.grade('nope', 'good', '2026-11-26')).toBeUndefined();
    expect(await dayLogRepo.get('2026-11-26')).toBeUndefined();
  });

  it('sums the last 7 days and lists decks', async () => {
    await dayLogRepo.update('2026-11-19', { cardsReviewed: { again: 9, hard: 9, good: 9, easy: 9 } });
    await dayLogRepo.update('2026-11-20', { cardsReviewed: { again: 1, hard: 0, good: 3, easy: 0 } });
    await dayLogRepo.update('2026-11-26', { cardsReviewed: { again: 0, hard: 1, good: 1, easy: 1 } });
    expect(await cardRepo.reviewedSince('2026-11-26')).toEqual({ again: 1, hard: 1, good: 4, easy: 1 });
    await cardRepo.addMany([{ deck: 'Networks', front: 'Q', back: 'A' }, { front: 'Q', back: 'A' }], '2026-11-26');
    expect(await cardRepo.decks()).toEqual(['General', 'Networks']);
    expect(deckName('  Operating   systems ')).toBe('Operating systems');
  });
});
