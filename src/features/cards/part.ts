/** What Claude can do with cards: fields on the tools, look kinds, context and rules. See console/partTypes.ts. */
import { CARD_DECK_CHARS, CARD_SIDE_CHARS, DEFAULT_DECK, cardRepo, deckName, type CardDraft } from '@/data/cardRepo';
import type { Card } from '@/data/types';
import type { AssistantPart, PartRun } from '@/features/console/partTypes';
import { given, list, longStr, obj, str, type Raw } from '@/features/console/raw';
import { recallOf } from '@/lib/study/srs';
import { findDeck } from './decks';
import { cardsWord, deckStats, dueLine, dueSummary, recallWords, type DeckStat } from './stats';

/** Cards one call may add. */
export const CARDS_MAX = 30;
/** Decks in the prompt's block. */
export const CONTEXT_DECKS = 8;
/** Due cards a look shows with their answers. */
export const LOOK_DUE = 10;
/** Questions a look with query "all" lists. */
export const LOOK_ALL = 60;

const s = { type: 'string' };

const FIELDS = {
  cards: { type: 'array', items: { type: 'object', properties: { q: s, a: s }, required: ['q', 'a'] } },
  deck: s,
};

function oneLine(text: string, max = 200): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** The deck a call means: an existing one when the name finds exactly one, else the name as given. */
async function deckFor(input: Raw, run: PartRun): Promise<string | undefined> {
  const wanted = str(input.deck, CARD_DECK_CHARS);
  if (!wanted) return DEFAULT_DECK;
  const m = findDeck(await cardRepo.decks(), wanted);
  if (m.kind === 'many') {
    run.problem(`"${wanted}" could be the deck ${m.names.map((n) => `"${n}"`).join(' or ')}; no cards were added. Ask which, then send that exact deck name.`);
    return undefined;
  }
  return m.kind === 'one' ? m.item : deckName(wanted);
}

async function runRemember(input: Raw, run: PartRun): Promise<void> {
  if (!given(input.cards)) {
    if (given(input.deck)) run.problem('deck names where cards go; send it with cards (each with q and a). Nothing was added.');
    return;
  }
  const raw = Array.isArray(input.cards) ? input.cards : obj(input.cards) ? [input.cards] : [];
  const items = list(raw);
  if (!items.length) {
    run.problem('cards is a list of objects, each with q (the question) and a (the answer); nothing was added.');
    return;
  }
  const deck = await deckFor(input, run);
  if (!deck) return;
  if (items.length > CARDS_MAX) run.problem(`Only ${CARDS_MAX} cards a call; the last ${items.length - CARDS_MAX} were not added. Send them in another call.`);
  const drafts: CardDraft[] = [];
  let incomplete = 0;
  for (const it of items.slice(0, CARDS_MAX)) {
    const front = longStr(typeof it.q === 'number' ? String(it.q) : it.q, CARD_SIDE_CHARS);
    const back = longStr(typeof it.a === 'number' ? String(it.a) : it.a, CARD_SIDE_CHARS);
    if (!front || !back) {
      incomplete += 1;
      continue;
    }
    drafts.push({ deck, front, back, from: 'talk' });
  }
  if (incomplete) run.problem(`${cardsWord(incomplete)} had no ${incomplete === 1 ? 'q or a' : 'q or a each'} and ${incomplete === 1 ? 'was' : 'were'} skipped.`);
  if (!drafts.length) return;
  const { added, skipped } = await cardRepo.addMany(drafts, run.date);
  if (added.length) run.keep(`${added.length} added to ${deck}`);
  if (skipped.length) {
    const shown = skipped.slice(0, 3).map((d) => `"${oneLine(d.front, 60)}"`);
    const more = skipped.length > 3 ? ` and ${skipped.length - 3} more` : '';
    run.problem(`${cardsWord(skipped.length)} already in ${deck} ${skipped.length === 1 ? 'was' : 'were'} skipped: ${shown.join(', ')}${more}.`);
  }
}

/* ---------------------------------- reading ---------------------------------- */

function deckLine(d: DeckStat): string {
  const bits = [cardsWord(d.total), `${d.due} due today`];
  if (d.fresh) bits.push(`${d.fresh} new`);
  bits.push(`${recallWords(d.recalled7, d.reviewed7)} in 7 days`);
  if (d.lapses) bits.push(`${d.lapses} lapse${d.lapses === 1 ? '' : 's'}`);
  if (d.suspended) bits.push(`${d.suspended} suspended`);
  return `- ${d.deck}: ${bits.join(', ')}`;
}

function qa(c: Card): string {
  return `- Q: ${oneLine(c.front, 300)} / A: ${oneLine(c.back, 300)}`;
}

async function lookCards(input: Raw, at: { date: string }): Promise<string> {
  const today = at.date;
  const all = await cardRepo.list();
  if (!all.length) return 'No cards yet. Cards go in with remember cards, in a deck named after the subject.';
  const wanted = str(input.name, CARD_DECK_CHARS);
  const decks = [...new Set(all.map((c) => c.deck))].sort((a, b) => a.localeCompare(b));
  let cards = all;
  let title = 'All decks';
  if (wanted) {
    const m = findDeck(decks, wanted);
    if (m.kind === 'many') throw new Error(`"${wanted}" could be ${m.names.join(' or ')}. Ask which.`);
    if (m.kind === 'none') throw new Error(`No deck called "${wanted}". Decks: ${decks.join(', ')}.`);
    cards = all.filter((c) => c.deck === m.item);
    title = m.item;
  }
  const stats = deckStats(cards, today);
  const sum = dueSummary(cards, today);
  const fresh = stats.reduce((n, d) => n + d.fresh, 0);
  const lines: string[] = [`${title}: ${cardsWord(cards.length)}, ${sum.due} due today, ${fresh} new.`];
  if (wanted) {
    const d = stats[0]!;
    lines.push(`Last 7 days: ${recallWords(d.recalled7, d.reviewed7)}. Lapses in all: ${d.lapses}.`);
  } else {
    const r = recallOf(await cardRepo.reviewedSince(today, 7));
    lines.push(`Last 7 days: ${recallWords(r.recalled, r.reviewed)}.`);
    lines.push('Decks:', ...stats.map(deckLine));
  }
  if (String(input.query ?? '').trim().toLowerCase() === 'all') {
    const sorted = [...cards].sort((a, b) => a.deck.localeCompare(b.deck) || a.createdAt.localeCompare(b.createdAt));
    lines.push(`Questions (${Math.min(LOOK_ALL, sorted.length)} of ${sorted.length}), answers left out:`);
    for (const c of sorted.slice(0, LOOK_ALL)) lines.push(`- ${wanted ? '' : `${c.deck}: `}${oneLine(c.front, 200)}${c.suspended ? ' (suspended)' : ''}`);
    return lines.join('\n');
  }
  const due = (await cardRepo.due(today)).filter((c) => !wanted || c.deck === title);
  if (due.length) {
    lines.push(`Due now (${Math.min(LOOK_DUE, due.length)} of ${due.length}), to ask one at a time:`);
    lines.push(...due.slice(0, LOOK_DUE).map(qa));
  } else lines.push(dueLine(sum, today));
  return lines.join('\n');
}

async function context(at: { date: string }): Promise<string | undefined> {
  const all = await cardRepo.list();
  if (!all.length) return undefined;
  const stats = deckStats(all, at.date);
  const lines = ['## Cards', ...stats.slice(0, CONTEXT_DECKS).map(deckLine)];
  if (stats.length > CONTEXT_DECKS) lines.push(`- and ${stats.length - CONTEXT_DECKS} more decks: look cards for the list.`);
  const sum = dueSummary(all, at.date);
  lines.push(sum.due ? `${sum.due} due today, about ${sum.minutes} minute${sum.minutes === 1 ? '' : 's'}.` : dueLine(sum, at.date));
  return lines.join('\n');
}

const RULES = `- Make cards when he has studied something and wants to keep it, or sends notes and asks. If he did not ask, offer once ("Want cards for this?") and take a no.
- A good card holds one fact or one step. Its question makes him recall, never recognise: no yes or no questions, no "which of these". The answer fits in two lines. Use his own terms and his course's notation. A process gets one card per step; a formula gets one card for the formula and one for when to use it. Make 5 to 15 cards a batch.
- Numericals do not make good cards: say so and offer a worked example in the notebook instead.
- A deck is a subject as he names it. Reuse the deck names you see under "Cards".
- Quizzing aloud ("quiz me on OS"): read the due cards with look cards, ask one at a time, wait for his answer, say right or wrong and the answer in one line, and move on. The schedule only moves when he reviews in the app; say so once.
- Use what you see: a deck with many lapses is a weak unit, so say which and suggest what to restudy. An exam coming up with few or no cards for it is worth one sentence.`;

const TOOL_NOTES = `remember: cards [{q, a}]: question cards he will review on a widening schedule, up to ${CARDS_MAX} a call; q is the question, a the answer in at most two lines. deck is the subject they go to, as he names it (default ${DEFAULT_DECK}); an existing deck's name or initials find it. A question already in the deck is skipped.
look cards (name, query): decks with cards, due today, new and recall over 7 days, then up to ${LOOK_DUE} due cards with answers for quizzing; name picks one deck; query "all" lists its questions without answers.`;

export const cardsPart: AssistantPart = {
  id: 'cards',
  shelf: { label: 'Cards', path: '/cards' },
  fields: { remember: FIELDS },
  run: { remember: runRemember },
  looks: { cards: lookCards },
  screens: { cards: { path: '/cards', label: 'Cards' } },
  describe: { remember: 'cards adds question cards for review to a deck (a subject).' },
  toolNotes: TOOL_NOTES,
  rules: { title: 'Study cards', body: RULES },
  context,
  examples: {
    setup: async () => {
      await cardRepo.addMany([{ deck: 'Operating systems', front: 'What is a context switch?', back: 'Saving one process state and loading the next.' }], '2099-01-01');
    },
    remember: { deck: 'OS', cards: [{ q: 'What does a page table map?', a: 'Virtual pages to physical frames.' }] },
    looks: [{ what: 'cards' }, { what: 'cards', name: 'Operating systems' }],
  },
};
