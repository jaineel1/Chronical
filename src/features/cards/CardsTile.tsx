import { Link } from 'react-router';
import { BUTTON_CLASS } from '@/ui/primitives';
import { useCards } from './queries';
import { dueLine, dueSummary } from './stats';

/**
 * Home: how many cards are due and how long they take, and Review, which opens the review at once.
 * Nothing with no cards. Reviewing costs no model call.
 */
export function CardsTile({ date, className = '' }: { date: string; className?: string }) {
  const cards = useCards();
  if (!cards || !cards.length) return null;
  const sum = dueSummary(cards, date);

  return (
    <section aria-label="Cards" className={`tile flex min-w-0 flex-col gap-2 p-4 lg:p-5 ${className}`} data-testid="tile-cards">
      <Link to="/cards" className="-my-1 flex min-h-11 items-center justify-between gap-3 rounded-inner text-chalk no-underline" data-testid="tile-cards-open">
        <h2 className="m-0 font-display text-[17px] font-semibold leading-tight">Cards</h2>
        <span className="text-[13px] text-ash">{cards.length} in all</span>
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="m-0 font-display text-[22px] font-semibold leading-snug" data-testid="tile-cards-line">
          {dueLine(sum, date)}
        </p>
        {sum.due ? (
          <Link to="/cards/review" className={`${BUTTON_CLASS.base} ${BUTTON_CLASS.outline}`} data-testid="tile-cards-review">
            Review
          </Link>
        ) : null}
      </div>
    </section>
  );
}
