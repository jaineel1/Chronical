import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { CARD_DECK_CHARS, CARD_SIDE_CHARS, cardRepo, deckName } from '@/data/cardRepo';
import type { Card } from '@/data/types';
import { BUTTON_CLASS, BackLink, Button, Field, TextArea, TextInput } from '@/ui/primitives';
import { useCards, useCardsToday } from './queries';
import { cardsWord, dueWords, isDue } from './stats';

function dueText(c: Card, today: string): string {
  if (c.suspended) return 'suspended';
  return isDue(c, today) ? 'due today' : `due ${dueWords(c.due, today)}`;
}

/** `/cards/deck/:name`: the deck's cards with their next due day; edit, move, suspend, delete. */
export function Deck() {
  const { name = '' } = useParams();
  const today = useCardsToday();
  const all = useCards();
  const [open, setOpen] = useState<string | null>(null);
  const cards = (all ?? []).filter((c) => c.deck === name).sort((a, b) => Number(!!a.suspended) - Number(!!b.suspended) || a.due.localeCompare(b.due) || a.createdAt.localeCompare(b.createdAt));
  const due = cards.filter((c) => isDue(c, today)).length;
  useShellBar(name || 'Deck', all ? cardsWord(cards.length) : undefined);
  if (!all) return <Page>{null}</Page>;
  const decks = [...new Set(all.map((c) => c.deck))].sort((a, b) => a.localeCompare(b));

  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BackLink to="/cards">All decks</BackLink>
        {due ? (
          <Link to={`/cards/review?deck=${encodeURIComponent(name)}`} className={`${BUTTON_CLASS.base} ${BUTTON_CLASS.primary}`} data-testid="deck-review">
            Review {due} due
          </Link>
        ) : null}
      </div>
      {cards.length ? (
        <section className="tile flex flex-col p-4 lg:p-5" aria-label={`Cards in ${name}`} data-testid="deck-cards">
          <ul className="m-0 flex list-none flex-col p-0">
            {cards.map((c) => (
              <li key={c.id} className="border-t border-line first:border-t-0" data-testid="deck-card">
                {open === c.id ? (
                  <CardEditor card={c} decks={decks} onDone={() => setOpen(null)} />
                ) : (
                  <button
                    type="button"
                    onClick={() => setOpen(c.id)}
                    className="flex min-h-14 w-full cursor-pointer items-start justify-between gap-3 border-0 bg-transparent px-0 py-3 text-left text-chalk"
                    aria-label={`Edit: ${c.front}`}
                  >
                    <span className={`min-w-0 flex-1 leading-snug ${c.suspended ? 'text-ash' : ''}`}>{c.front}</span>
                    <span className={`shrink-0 text-[13px] ${isDue(c, today) ? 'text-chalk' : 'text-ash'}`}>{dueText(c, today)}</span>
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="m-0 text-ash" data-testid="deck-empty">
          No cards in {name || 'this deck'}. Ask Claude for cards on it, or{' '}
          <Link to="/cards" className="link">
            add one
          </Link>
          .
        </p>
      )}
    </Page>
  );
}

/** One card opened: its two sides and deck, Save, Suspend or Resume, and Delete in two steps. */
export function CardEditor({ card, decks, onDone }: { card: Card; decks: string[]; onDone: () => void }) {
  const [front, setFront] = useState(card.front);
  const [back, setBack] = useState(card.back);
  const [deck, setDeck] = useState(card.deck);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    const f = front.trim().slice(0, CARD_SIDE_CHARS);
    const b = back.trim().slice(0, CARD_SIDE_CHARS);
    if (!f || !b) {
      setError('A card needs a question and an answer.');
      return;
    }
    await cardRepo.put({ ...card, front: f, back: b, deck: deckName(deck) });
    onDone();
  }

  const listId = `decks-${card.id}`;
  return (
    <form
      className="flex flex-col gap-3 py-3"
      onSubmit={(e) => void save(e)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onDone();
      }}
      data-testid="card-editor"
    >
      <Field label="Question">
        <TextInput value={front} onChange={(e) => setFront(e.target.value)} maxLength={CARD_SIDE_CHARS} autoFocus />
      </Field>
      <Field label="Answer">
        <TextArea value={back} onChange={(e) => setBack(e.target.value)} maxLength={CARD_SIDE_CHARS} rows={3} />
      </Field>
      <Field label="Deck" hint="Type another deck's name to move the card.">
        <TextInput value={deck} onChange={(e) => setDeck(e.target.value)} maxLength={CARD_DECK_CHARS} list={listId} autoComplete="off" />
      </Field>
      <datalist id={listId}>
        {decks.map((d) => (
          <option key={d} value={d} />
        ))}
      </datalist>
      {error ? (
        <p className="m-0 text-[13px] text-bad" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="outline">
          Save
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            void cardRepo.put({ ...card, suspended: !card.suspended }).then(onDone);
          }}
        >
          {card.suspended ? 'Resume' : 'Suspend'}
        </Button>
        {sure ? (
          <>
            <Button type="button" variant="text" className="min-h-11 text-bad" onClick={() => void cardRepo.remove(card.id)} data-testid="card-delete-sure">
              Delete for good
            </Button>
            <Button type="button" variant="text" className="min-h-11" onClick={() => setSure(false)}>
              Keep it
            </Button>
          </>
        ) : (
          <Button type="button" variant="text" className="min-h-11" onClick={() => setSure(true)} data-testid="card-delete">
            Delete
          </Button>
        )}
        <Button type="button" variant="text" className="min-h-11 ml-auto" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

