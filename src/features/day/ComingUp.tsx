import { Link } from 'react-router';
import { useProfile } from '@/data/hooks';
import { setQuestDone } from '@/features/morning/QuestList';
import { datedRepo } from '@/data/datedRepo';
import { useTileItems, useTodayQuests } from '@/features/upcoming/queries';
import { DEFAULT_ROLLOVER_HOUR } from '@/lib/dates';
import { comingUp, type ComingRow } from './comingRows';

/** The same two writes as the home tile: a dated item is done, or a quest on its day's log. */
function tickRow(row: ComingRow, done: boolean): Promise<unknown> {
  return row.ref.kind === 'dated' ? datedRepo.setDone(row.ref.id, done) : setQuestDone(row.ref.date, row.ref.id, done);
}

const PILL: Record<ComingRow['tone'], string> = {
  time: 'bg-ember/15 text-ember font-medium',
  plain: 'bg-slate-2 text-ash',
  late: 'bg-slate-2 text-bad',
};

/**
 * What is owed, in groups: late, today, tomorrow, this week, later; eight rows at most. A tick marks the item
 * done as the home tile does. Today and days ahead only; the list is always from today.
 */
export function ComingUp({ today }: { today: string }) {
  const profile = useProfile();
  const rollover = profile?.settings?.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const items = useTileItems(today, rollover);
  const quests = useTodayQuests(today);
  if (!items || !quests) return null;
  const groups = comingUp(items, quests, today);

  return (
    <section aria-label="Coming up" className="tile flex min-w-0 flex-col gap-1 p-5 lg:p-7" data-testid="day-coming-up">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h2 className="m-0 font-display text-[22px] leading-tight font-semibold">Coming up</h2>
        <Link to="/upcoming" className="inline-flex min-h-11 items-center text-[16px] font-medium text-ember no-underline hover:underline" data-testid="coming-see-all">
          See all
        </Link>
      </div>
      {groups.length ? (
        groups.map((g) => (
          <div key={g.id} className="flex flex-col" data-testid={`coming-${g.id}`}>
            <h3 className="m-0 pt-4 pb-1 text-[13px] leading-none font-medium tracking-[0.08em] text-ash uppercase">{g.title}</h3>
            <ul className="m-0 flex list-none flex-col p-0">
              {g.rows.map((r) => (
                <li key={r.key} className="border-b border-line last:border-b-0">
                  <label className="flex min-h-14 cursor-pointer items-center gap-4 py-2" data-testid="coming-row">
                    <input type="checkbox" className="check m-0 shrink-0" checked={r.done} onChange={(e) => void tickRow(r, e.target.checked)} aria-label={`Done: ${r.text}`} />
                    <span className={`min-w-0 flex-1 text-[17px] leading-snug ${r.done ? 'text-ash line-through decoration-1' : ''}`}>{r.text}</span>
                    <span className={`shrink-0 rounded-full px-3.5 py-1.5 text-[14px] leading-none whitespace-nowrap ${PILL[r.tone]}`} data-testid="coming-pill" data-tone={r.tone}>
                      {r.pill}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        ))
      ) : (
        <p className="m-0 flex flex-wrap items-baseline gap-x-3 gap-y-1 pt-2 text-ash" data-testid="coming-empty">
          <span>Nothing with a date yet. Tell Claude about an exam, a deadline or a bill.</span>
          <Link to="/upcoming" className="link inline-flex min-h-11 items-center text-chalk">
            Add one
          </Link>
        </p>
      )}
    </section>
  );
}
