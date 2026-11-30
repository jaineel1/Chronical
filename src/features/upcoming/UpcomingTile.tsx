import { Link } from 'react-router';
import { datedRepo } from '@/data/datedRepo';
import { useProfile } from '@/data/hooks';
import { setQuestDone } from '@/features/morning/QuestList';
import { DEFAULT_ROLLOVER_HOUR } from '@/lib/dates';
import { tileRows, weekCount, type TileRow } from './horizon';
import { useTileItems, useTodayQuests } from './queries';

function tick(row: TileRow, done: boolean): Promise<unknown> {
  return row.ref.kind === 'dated' ? datedRepo.setDone(row.ref.id, done) : setQuestDone(row.ref.date, row.ref.id, done);
}

/**
 * Home: one list of what is owed. Late items, today's items with today's promises and quests, then
 * the next few with how far away they are and the hours left. Ticks write at once, with no model call.
 */
export function UpcomingTile({ date, className = '', note }: { date: string; className?: string; /** Said after the count, such as "kept 6 of 9 promises". */ note?: string }) {
  const profile = useProfile();
  const rollover = profile?.settings?.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const items = useTileItems(date, rollover);
  const quests = useTodayQuests(date);
  if (!items || !quests) return null;
  const rows = tileRows(items, quests, date);
  const count = weekCount(items, date);

  return (
    <section aria-label="Coming up" className={`tile flex min-w-0 flex-col gap-1 p-4 lg:p-5 ${className}`} data-testid="tile-upcoming">
      <Link to="/upcoming" className="-my-1 flex min-h-11 items-center justify-between gap-3 rounded-inner text-chalk no-underline" data-testid="tile-upcoming-open">
        <h2 className="m-0 font-display text-[17px] font-semibold leading-tight">Coming up</h2>
        {count || note ? <span className="text-right text-[13px] text-ash" data-testid="tile-upcoming-note">{[count ? `${count} this week` : '', note ?? ''].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase())}</span> : null}
      </Link>
      {rows.length ? (
        <ul className="m-0 flex list-none flex-col p-0">
          {rows.map((r) => (
            <li key={r.key} className="border-t border-line first:border-t-0">
              <label className="flex min-h-11 cursor-pointer items-center gap-3 py-2" data-testid="upcoming-row">
                <input type="checkbox" className="check m-0 shrink-0" checked={r.done} onChange={(e) => void tick(r, e.target.checked)} aria-label={`Done: ${r.text}`} />
                <span className={`min-w-0 flex-1 leading-snug ${r.done ? 'text-ash line-through decoration-1' : ''}`}>{r.text}</span>
                <span className="flex shrink-0 items-center gap-2 text-right text-[13px]">
                  {r.late ? <i className="inline-block h-2 w-2 rounded-full bg-bad" aria-hidden="true" /> : null}
                  <span className={r.late ? 'text-bad' : 'text-ash'}>{r.when}</span>
                  {r.hours ? <span className="text-ash">{r.hours}</span> : null}
                </span>
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px] leading-snug text-ash">
          <span>Nothing with a date yet. Tell Claude about an exam, a deadline or a bill.</span>
          <Link to="/upcoming" className="link inline-flex min-h-11 items-center text-chalk">
            Add one
          </Link>
        </p>
      )}
    </section>
  );
}
