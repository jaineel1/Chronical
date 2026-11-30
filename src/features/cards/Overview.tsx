import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { CARD_DECK_CHARS, CARD_SIDE_CHARS, DEFAULT_DECK, cardRepo, deckName } from '@/data/cardRepo';
import { BUTTON_CLASS, Button, Field, TextArea, TextInput } from '@/ui/primitives';
import { useCards, useCardsToday, useReviewedWeek } from './queries';
import { cardsWord, deckStats, dueLine, dueSummary, recallWords } from './stats';
import { recallOf } from '@/lib/study/srs';

export function deckPath(deck: string): string {
  return `/cards/deck/${encodeURIComponent(deck)}`;
}

/** `/cards`: what is due with Start review (the one primary action), the decks, and Add a card. */
export function Overview() {
  const today = useCardsToday();
  const cards = useCards();
  const week = useReviewedWeek(today);
  useShellBar('Cards', cards?.length ? cardsWord(cards.length) : undefined);
  if (!cards) return <Page>{null}</Page>;
  const sum = dueSummary(cards, today);
  const decks = deckStats(cards, today);
  const r = recallOf(week);

  return (
    <Page>
      {cards.length ? (
        <section className="tile flex flex-col gap-3 p-4 lg:p-5" aria-label="Due now" data-testid="cards-due">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="m-0 font-display text-[17px] font-semibold leading-tight">Due now</h2>
            <span className="text-[13px] text-ash">Last 7 days: {recallWords(r.recalled, r.reviewed)}</span>
          </div>
          <p className="m-0 font-display text-[22px] font-semibold leading-snug" data-testid="cards-due-line">
            {dueLine(sum, today)}
          </p>
          {sum.due ? (
            <Link to="/cards/review" className={`${BUTTON_CLASS.base} ${BUTTON_CLASS.primary} ${BUTTON_CLASS.lg} self-start`} data-testid="cards-start">
              Start review
            </Link>
          ) : null}
        </section>
      ) : (
        <p className="m-0 text-ash" data-testid="cards-empty">
          No cards yet. Send Claude your notes and ask for cards, or add one below.
        </p>
      )}

      {decks.length ? (
        <section className="tile flex flex-col gap-1 p-4 lg:p-5" aria-label="Decks" data-testid="cards-decks">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="m-0 font-display text-[17px] font-semibold leading-tight">Decks</h2>
            <span className="text-[13px] text-ash">{decks.length}</span>
          </div>
          <ul className="m-0 flex list-none flex-col p-0">
            {decks.map((d) => (
              <li key={d.deck} className="border-t border-line first:border-t-0">
                <Link to={deckPath(d.deck)} className="flex min-h-14 items-center justify-between gap-3 py-2.5 text-chalk no-underline" data-testid="deck-row">
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">{d.deck}</span>
                    <span className="text-[13px] text-ash">
                      {cardsWord(d.total)}, {recallWords(d.recalled7, d.reviewed7)} this week
                      {d.lapses ? `, ${d.lapses} forgotten in all` : ''}
                    </span>
                  </span>
                  <span className={`shrink-0 text-[13px] ${d.due ? 'text-chalk' : 'text-ash'}`}>{d.due ? `${d.due} due` : 'none due'}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <AddCard decks={decks.map((d) => d.deck)} today={today} />
    </Page>
  );
}

/** Add one card by hand: deck, question, answer. No model call. */
export function AddCard({ decks, today }: { decks: string[]; today: string }) {
  const [deck, setDeck] = useState('');
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const placeholder = decks[0] ?? DEFAULT_DECK;

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    const q = front.trim();
    const a = back.trim();
    if (!q || !a) {
      setNote({ ok: false, text: q ? 'Add the answer too.' : 'Write the question first.' });
      return;
    }
    const name = deckName(deck || placeholder);
    const { added } = await cardRepo.addMany([{ deck: name, front: q, back: a, from: 'you' }], today);
    if (!added.length) {
      setNote({ ok: false, text: `${name} already has that question.` });
      return;
    }
    setFront('');
    setBack('');
    setNote({ ok: true, text: `Added to ${name}. It is due today.` });
  }

  const onAnswerKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void submit();
  };

  return (
    <section className="tile flex flex-col gap-3 p-4 lg:p-5" aria-label="Add a card">
      <h2 className="m-0 font-display text-[17px] font-semibold leading-tight">Add a card</h2>
      <form className="flex flex-col gap-3" onSubmit={(e) => void submit(e)} data-testid="add-card">
        <Field label="Deck">
          <TextInput value={deck} onChange={(e) => setDeck(e.target.value)} placeholder={placeholder} maxLength={CARD_DECK_CHARS} list="card-decks" autoComplete="off" />
        </Field>
        <datalist id="card-decks">
          {decks.map((d) => (
            <option key={d} value={d} />
          ))}
        </datalist>
        <Field label="Question">
          <TextInput value={front} onChange={(e) => setFront(e.target.value)} maxLength={CARD_SIDE_CHARS} placeholder="What does a page table map?" />
        </Field>
        <Field label="Answer" hint="Ctrl or Cmd and Enter adds it.">
          <TextArea value={back} onChange={(e) => setBack(e.target.value)} onKeyDown={onAnswerKey} maxLength={CARD_SIDE_CHARS} rows={3} />
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="outline">
            Add card
          </Button>
          {note ? (
            <span role="status" className={`text-[13px] ${note.ok ? 'text-ash' : 'text-bad'}`}>
              {note.text}
            </span>
          ) : null}
        </div>
      </form>
    </section>
  );
}
