import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { cardRepo } from '@/data/cardRepo';
import { CARD_GRADES, type Card, type CardGrade } from '@/data/types';
import { intervalLabel, nextIntervals } from '@/lib/study/srs';
import { BUTTON_CLASS, Button } from '@/ui/primitives';
import { useCards, useCardsToday } from './queries';
import { dueLine, dueSummary } from './stats';

const GRADE_LABEL: Record<CardGrade, string> = { again: 'Again', hard: 'Hard', good: 'Good', easy: 'Easy' };

interface Session {
  /** Card ids in the order they are asked; a card graded again is added to the end. */
  queue: string[];
  at: number;
  /** The last grade of each card seen this session. */
  last: Record<string, CardGrade>;
}

/** What a grade does to the session: move on, and send a forgotten card to the end. Pure. */
export function afterGrade(s: Session, id: string, grade: CardGrade): Session {
  return { queue: grade === 'again' ? [...s.queue, id] : s.queue, at: s.at + 1, last: { ...s.last, [id]: grade } };
}

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
}

/** `/cards/review` (optionally `?deck=`): one due card at a time, every grade stored at once. */
export function Review() {
  const today = useCardsToday();
  const [params] = useSearchParams();
  const deck = params.get('deck') ?? undefined;
  const all = useCards();
  const [session, setSession] = useState<Session | null>(null);
  const [cards, setCards] = useState<Record<string, Card>>({});
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);

  // The queue is fixed when the review opens, so cards do not shuffle under him as grades are written.
  useEffect(() => {
    let live = true;
    void cardRepo.due(today).then((due) => {
      if (!live) return;
      const list = deck ? due.filter((c) => c.deck === deck) : due;
      setCards(Object.fromEntries(list.map((c) => [c.id, c])));
      setSession({ queue: list.map((c) => c.id), at: 0, last: {} });
      setShown(false);
    });
    return () => {
      live = false;
    };
  }, [today, deck]);

  const id = session && session.at < session.queue.length ? session.queue[session.at] : undefined;
  const card = id ? cards[id] : undefined;
  const total = session?.queue.length ?? 0;
  const finished = !!session && !card;
  useShellBar('Review', deck);

  const grade = useCallback(
    async (g: CardGrade) => {
      if (!session || !card || busy) return;
      setBusy(true);
      setError(null);
      try {
        const next = await cardRepo.grade(card.id, g, today);
        if (next) setCards((c) => ({ ...c, [next.id]: next }));
        setSession((s) => (s ? afterGrade(s, card.id, g) : s));
        setShown(false);
        top.current?.scrollIntoView?.({ block: 'start' });
      } catch {
        setError('That grade was not saved. Try again.');
      } finally {
        setBusy(false);
      }
    },
    [session, card, busy, today],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!card || e.altKey || e.ctrlKey || e.metaKey || isTyping(e.target)) return;
      const onButton = (e.target as HTMLElement | null)?.tagName === 'BUTTON' || (e.target as HTMLElement | null)?.tagName === 'A';
      if (!shown && (e.key === ' ' || e.key === 'Enter')) {
        if (onButton) return; // the focused control acts on its own
        e.preventDefault();
        setShown(true);
        return;
      }
      if (shown && /^[1-4]$/.test(e.key)) {
        e.preventDefault();
        void grade(CARD_GRADES[Number(e.key) - 1]!);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [card, shown, grade]);

  if (!session || !all) return <Page>{null}</Page>;

  if (finished) {
    const seen = Object.values(session.last);
    const recalled = seen.filter((g) => g !== 'again').length;
    const sum = dueSummary(all, today);
    const next = sum.due ? `${sum.due} still due.` : sum.next ? dueLine(sum, today).replace('Nothing due. ', '') : 'Nothing else scheduled.';
    return (
      <Page>
        <section className="tile flex flex-col gap-3 p-4 lg:p-5" data-testid="review-done" aria-live="polite">
          <h2 className="m-0 font-display text-[22px] font-semibold leading-snug">
            {seen.length ? `${seen.length} reviewed, ${recalled} recalled.` : 'Nothing due right now.'} {next}
          </h2>
          <div className="flex flex-wrap gap-3">
            <Link to="/cards" className={`${BUTTON_CLASS.base} ${BUTTON_CLASS.outline}`}>
              Back to cards
            </Link>
            <Link to="/" className={`${BUTTON_CLASS.base} ${BUTTON_CLASS.text} min-h-11`}>
              Home
            </Link>
          </div>
        </section>
      </Page>
    );
  }

  const intervals = nextIntervals(card!, today);
  // Like Page, but filling the height, so on a phone the buttons rest at the bottom under the thumb.
  return (
    <div className="flex w-full flex-1 flex-col gap-3 px-4 pt-2 pb-4 lg:max-w-[800px] lg:px-8 lg:pt-3">
      <div ref={top} className="flex flex-1 flex-col gap-3" data-testid="review">
        <p className="m-0 flex items-center justify-between text-[13px] text-ash">
          <span data-testid="review-progress">
            {session.at + 1} of {total}
          </span>
          <span>{card!.deck}</span>
        </p>
        <section aria-label="Question" className="tile flex flex-col gap-4 p-5 lg:p-6">
          <p className="m-0 whitespace-pre-line font-display text-[22px] font-semibold leading-snug lg:text-[26px]" data-testid="review-question">
            {card!.front}
          </p>
          {shown ? (
            <div className="border-t border-line pt-4" aria-live="polite">
              <p className="m-0 whitespace-pre-line text-[17px] leading-[1.55]" data-testid="review-answer">
                {card!.back}
              </p>
            </div>
          ) : null}
        </section>
        {error ? (
          <p className="m-0 text-bad" role="alert">
            {error}
          </p>
        ) : null}
        <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+84px)] z-10 mt-auto mr-[var(--dock-room,0px)] bg-coal pt-1 pb-1 lg:bottom-4 lg:mt-0">
          {shown ? (
            <div className="grid grid-cols-4 gap-2" role="group" aria-label="How well did you remember">
              {CARD_GRADES.map((g, i) => (
                <button
                  type="button"
                  key={g}
                  disabled={busy}
                  onClick={() => void grade(g)}
                  className="flex min-h-14 cursor-pointer flex-col items-center justify-center rounded-full border-0 bg-slate-2 px-2 py-1.5 text-chalk transition-transform duration-[120ms] hover:bg-line active:scale-[0.98] disabled:cursor-default disabled:opacity-50"
                  aria-keyshortcuts={String(i + 1)}
                  aria-label={`${GRADE_LABEL[g]}, next ${intervalLabel(intervals[g]) === 'today' ? 'today' : `in ${intervalLabel(intervals[g])}`}`}
                  data-testid={`grade-${g}`}
                >
                  <span className="text-[15px] font-medium leading-tight">{GRADE_LABEL[g]}</span>
                  <span className="text-[12px] leading-tight text-ash-2">{intervalLabel(intervals[g])}</span>
                </button>
              ))}
            </div>
          ) : (
            <Button size="lg" className="w-full" onClick={() => setShown(true)} aria-keyshortcuts="Space Enter" data-testid="review-show">
              Show answer
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
