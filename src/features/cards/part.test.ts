import { beforeEach, describe, expect, it } from 'vitest';
import { CARD_SIDE_CHARS, cardRepo } from '@/data/cardRepo';
import { profileRepo, resetAll } from '@/data/repo';
import type { PartRun } from '@/features/console/partTypes';
import type { Raw } from '@/features/console/raw';
import { findDeck } from './decks';
import { CARDS_MAX, cardsPart } from './part';

const today = '2026-11-26';

function runner(date = today) {
  const kept: string[] = [];
  const problems: string[] = [];
  const run: PartRun = { date, now: new Date(`${date}T12:00:00`), keep: (t) => kept.push(t), problem: (t) => problems.push(t) };
  return { kept, problems, go: (input: Raw) => cardsPart.run!.remember!(input, run) };
}

const look = (input: Raw) => cardsPart.looks!.cards!(input, { date: today });
const context = () => cardsPart.context!({ date: today, now: new Date(`${today}T12:00:00`) });
const qa = (n: number, prefix = 'Q') => Array.from({ length: n }, (_, i) => ({ q: `${prefix} ${i + 1}?`, a: `Answer ${i + 1}` }));

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('remember cards', () => {
  it('does nothing without its fields', async () => {
    const r = runner();
    await r.go({ facts: ['x'] });
    expect(r.kept).toEqual([]);
    expect(r.problems).toEqual([]);
  });

  it('adds cards to the deck given, from the talk, due today', async () => {
    const r = runner();
    await r.go({ deck: 'Operating systems', cards: qa(12) });
    expect(r.kept).toEqual(['12 added to Operating systems']);
    const cards = await cardRepo.list();
    expect(cards).toHaveLength(12);
    expect(cards.every((c) => c.from === 'talk' && c.due === today && c.deck === 'Operating systems')).toBe(true);
  });

  it('uses the default deck without a name, and keeps line breaks in answers', async () => {
    const r = runner();
    await r.go({ cards: [{ q: 'What is a semaphore?', a: 'An integer counter.\nwait and signal change it.' }] });
    expect(r.kept).toEqual(['1 added to General']);
    expect((await cardRepo.list())[0]!.back).toBe('An integer counter.\nwait and signal change it.');
  });

  it('skips a question already in the deck and says so', async () => {
    const r = runner();
    await r.go({ deck: 'OS', cards: qa(2) });
    await r.go({ deck: 'OS', cards: [...qa(2), { q: 'New one?', a: 'Yes' }] });
    expect(r.kept).toEqual(['2 added to OS', '1 added to OS']);
    expect(r.problems).toEqual(['2 cards already in OS were skipped: "Q 1?", "Q 2?".']);
  });

  it('finds an existing deck by case, words and initials', async () => {
    await cardRepo.addMany([{ deck: 'Operating systems', front: 'x', back: 'y' }], today);
    const r = runner();
    await r.go({ deck: 'operating SYSTEMS', cards: qa(1, 'A') });
    await r.go({ deck: 'OS', cards: qa(1, 'B') });
    await r.go({ deck: 'systems', cards: qa(1, 'C') });
    expect(r.kept).toEqual(['1 added to Operating systems', '1 added to Operating systems', '1 added to Operating systems']);
    expect(await cardRepo.decks()).toEqual(['Operating systems']);
  });

  it('asks between two decks and adds nothing', async () => {
    await cardRepo.addMany([{ deck: 'Operating systems', front: 'x', back: 'y' }, { deck: 'Organic synthesis', front: 'x', back: 'y' }], today);
    const r = runner();
    await r.go({ deck: 'OS', cards: qa(2) });
    expect(r.kept).toEqual([]);
    expect(r.problems[0]).toMatch(/"Operating systems" or "Organic synthesis"/);
    expect(await cardRepo.list()).toHaveLength(2);
  });

  it('starts a new deck for a name that only shares a word', async () => {
    await cardRepo.addMany([{ deck: 'Computer graphics', front: 'x', back: 'y' }], today);
    const r = runner();
    await r.go({ deck: 'Computer networks', cards: qa(1) });
    expect(r.kept).toEqual(['1 added to Computer networks']);
  });

  it('caps the count and the length, and reports bad input', async () => {
    const r = runner();
    await r.go({ deck: 'Big', cards: qa(CARDS_MAX + 5) });
    expect(r.kept).toEqual([`${CARDS_MAX} added to Big`]);
    expect(r.problems).toEqual([`Only ${CARDS_MAX} cards a call; the last 5 were not added. Send them in another call.`]);

    const r2 = runner();
    await r2.go({ deck: 'Long', cards: [{ q: 'L'.repeat(2000), a: 'x' }, { q: 'no answer' }, 'junk'] });
    expect(r2.kept).toEqual(['1 added to Long']);
    expect(r2.problems).toEqual(['1 card had no q or a and was skipped.']);
    expect((await cardRepo.inDeck('Long'))[0]!.front).toHaveLength(CARD_SIDE_CHARS);

    const r3 = runner();
    await r3.go({ cards: 'make cards' });
    await r3.go({ deck: 'OS' });
    expect(r3.kept).toEqual([]);
    expect(r3.problems).toHaveLength(2);
  });
});

describe('look cards', () => {
  beforeEach(async () => {
    const { added } = await cardRepo.addMany(
      [
        { deck: 'Operating systems', front: 'What is a context switch?', back: 'Saving one state, loading the next.' },
        { deck: 'Operating systems', front: 'What is thrashing?', back: 'Swapping more than running.' },
        { deck: 'Computer networks', front: 'What does ARP resolve?', back: 'IP addresses to MAC addresses.' },
      ],
      today,
    );
    await cardRepo.grade(added[0]!.id, 'good', today);
    await cardRepo.grade(added[2]!.id, 'again', today);
  });

  it('without a name: every deck, recall and the due cards with answers', async () => {
    const text = await look({ what: 'cards' });
    expect(text).toContain('All decks: 3 cards, 2 due today, 2 new.');
    expect(text).toContain('Last 7 days: 1 of 2 recalled.');
    expect(text).toContain('- Operating systems: 2 cards, 1 due today, 1 new, 1 of 1 recalled in 7 days');
    expect(text).toContain('- Computer networks: 1 card, 1 due today, 1 new, 0 of 1 recalled in 7 days');
    expect(text).toContain('- Q: What is thrashing? / A: Swapping more than running.');
  });

  it('with a name: that deck only, by initials too', async () => {
    const text = await look({ what: 'cards', name: 'OS' });
    expect(text.split('\n')[0]).toBe('Operating systems: 2 cards, 1 due today, 1 new.');
    expect(text).not.toContain('ARP');
  });

  it('query all lists questions without answers', async () => {
    const text = await look({ what: 'cards', name: 'Operating systems', query: 'all' });
    expect(text).toContain('- What is a context switch?');
    expect(text).not.toContain('Saving one state');
  });

  it('names the decks when the name finds none', async () => {
    await expect(look({ what: 'cards', name: 'Biology' })).rejects.toThrow('No deck called "Biology". Decks: Computer networks, Operating systems.');
  });
});

describe('context', () => {
  it('is undefined with no cards', async () => {
    expect(await context()).toBeUndefined();
    expect(await look({ what: 'cards' })).toMatch(/^No cards yet/);
  });

  it('a line per deck and the total with minutes', async () => {
    await cardRepo.addMany(qa(8).map((c) => ({ deck: 'Operating systems', front: c.q, back: c.a })), today);
    const text = (await context())!;
    expect(text.split('\n')).toEqual(['## Cards', '- Operating systems: 8 cards, 8 due today, 8 new, none reviewed in 7 days', '8 due today, about 2 minutes.']);
  });

  it('says when the next cards are due when none are due now', async () => {
    const { added } = await cardRepo.addMany(qa(3).map((c) => ({ deck: 'OS', front: c.q, back: c.a })), today);
    for (const c of added) await cardRepo.grade(c.id, 'hard', today);
    expect((await context())!.split('\n').at(-1)).toBe('Nothing due. Next: 3 tomorrow.');
  });

  it('stays short with many decks', async () => {
    for (let i = 0; i < 12; i++) await cardRepo.addMany([{ deck: `Subject number ${i}`, front: 'q', back: 'a' }], today);
    const text = (await context())!;
    expect(text.split('\n').filter((l) => l.startsWith('- Subject'))).toHaveLength(8);
    expect(text).toContain('and 4 more decks');
    expect(text.length).toBeLessThan(1200);
  });
});

describe('findDeck', () => {
  it('matches strictly', () => {
    const decks = ['Operating systems', 'Computer networks', 'CN unit 2'];
    expect(findDeck(decks, 'os')).toEqual({ kind: 'one', item: 'Operating systems' });
    expect(findDeck(decks, 'CN')).toEqual({ kind: 'one', item: 'CN unit 2' });
    expect(findDeck(decks.slice(0, 2), 'CN')).toEqual({ kind: 'one', item: 'Computer networks' });
    expect(findDeck(decks, 'cn unit 2')).toEqual({ kind: 'one', item: 'CN unit 2' });
    expect(findDeck(decks, 'CN unit 3')).toEqual({ kind: 'none' });
    expect(findDeck(decks, 'Computer graphics')).toEqual({ kind: 'none' });
  });
});
