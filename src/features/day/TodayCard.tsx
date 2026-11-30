import { Link } from 'react-router';
import { useRoutinesForDate } from '@/data/hooks';
import { useRecentDays } from '@/features/console/queries';
import { daysBetween, formatLongDate } from '@/lib/dates';
import { mondayOf, weekDates } from '@/lib/game/calendar';
import { dayRoutines } from './todayRows';
import { tickRoutine, useDayToday } from './queries';
import { routineXp, xpText } from './xp';

const DAY_LETTER = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** Done over total, an ember arc on a quiet track. */
function Ring({ done, total }: { done: number; total: number }) {
  const r = 44;
  const c = 2 * Math.PI * r;
  const share = total ? done / total : 0;
  return (
    <div className="relative grid h-[104px] w-[104px] shrink-0 place-items-center lg:h-[128px] lg:w-[128px]" role="img" aria-label={`${done} of ${total} routines done`} data-testid="today-ring" data-share={share}>
      <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden="true" focusable="false">
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth="9" className="stroke-slate-2" />
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth="9" strokeLinecap="round" className="stroke-ember" strokeDasharray={`${Math.max(c * share, 0.01)} ${c}`} />
      </svg>
      <span className="figure relative text-[34px] lg:text-[40px]" data-testid="today-done">
        {done}
        <span className="text-[20px] text-ash lg:text-[24px]">/{total}</span>
      </span>
    </div>
  );
}

/** The week, Monday first: seven small bars filled by the share of routines done, the day in view outlined. */
function WeekBars({ date, today }: { date: string; today: string }) {
  const week = weekDates(mondayOf(date));
  const days = useRecentDays(week[6] ?? date, 14);
  const share = new Map((days ?? []).map((d) => [d.date, d.routines]));
  const label = week.map((d, i) => `${DAY_LETTER[i]} ${d > today ? 'to come' : share.get(d) === undefined ? 'nothing scheduled' : `${Math.round((share.get(d) ?? 0) * 100)}%`}`).join(', ');
  return (
    <div role="img" aria-label={`This week: ${label}`} className="flex items-end justify-between gap-2 lg:gap-2.5" data-testid="week-bars">
      {week.map((d, i) => {
        const s = share.get(d);
        const future = d > today;
        return (
          <span key={d} className="flex flex-col items-center gap-2">
            <span
              className={`relative block h-[68px] w-[22px] overflow-hidden rounded-full lg:h-[72px] lg:w-[24px] ${future ? 'border border-dashed border-line' : 'bg-slate-2'} ${d === date ? 'outline-2 outline-offset-2 outline-ember' : ''}`}
              data-testid="week-bar"
              data-day={d}
            >
              {!future && s !== undefined && s > 0 ? <span className="absolute inset-x-0 bottom-0 block rounded-full bg-ember" style={{ height: `${Math.max(16, s * 100)}%` }} /> : null}
            </span>
            <span className={`text-[13px] leading-none font-medium ${d === date ? 'text-ember' : 'text-ash'}`}>{DAY_LETTER[i]}</span>
          </span>
        );
      })}
    </div>
  );
}

function titleFor(date: string, today: string): string {
  const n = daysBetween(today, date);
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : formatLongDate(date).split(',')[0] ?? 'Day';
}

/**
 * The day's routines: a ring with done over total, one row per routine scheduled that day with the XP it
 * earns when done, and the week. Only today can be ticked; another day shows its routines as they stand.
 */
export function TodayCard({ date }: { date: string }) {
  const { today, rollover } = useDayToday();
  const rows = useRoutinesForDate(date);
  const tickable = date === today;
  const list = rows ? dayRoutines(rows, date, today, rollover) : undefined;
  const done = list?.filter((r) => r.done).length ?? 0;
  const left = (list?.length ?? 0) - done;
  const past = date < today;
  const status = !list?.length ? '' : tickable ? (left === 0 ? 'All done' : `${left} to go`) : past ? (left === 0 ? 'All done' : `${done} of ${list.length} done`) : `${list.length} scheduled`;

  return (
    <section aria-label={titleFor(date, today)} className="tile flex min-w-0 flex-col p-5 lg:p-7" data-testid="day-today" data-date={date}>
      {!list ? null : list.length === 0 ? (
        <div className="flex flex-col gap-3">
          <h2 className="m-0 font-display text-[22px] font-semibold">{titleFor(date, today)}</h2>
          <p className="m-0 text-ash" data-testid="today-empty">
            {past ? 'Nothing was scheduled.' : 'Nothing scheduled. Tell Claude your routines.'}
          </p>
          <WeekBars date={date} today={today} />
        </div>
      ) : (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-5 gap-y-4 lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:items-start lg:gap-x-8">
          <div className="lg:row-span-2 lg:self-center">
            <Ring done={done} total={list.length} />
          </div>
          <div className="flex min-w-0 items-baseline justify-between gap-3">
            <h2 className="m-0 font-display text-[22px] leading-tight font-semibold">{titleFor(date, today)}</h2>
            <span className="text-[14px] whitespace-nowrap text-ash" data-testid="today-status">
              {status}
            </span>
          </div>
          <ul className="col-span-2 m-0 flex list-none flex-col gap-2 p-0 lg:col-span-1 lg:col-start-2 lg:row-start-2" aria-label={`${titleFor(date, today)}'s routines`} data-testid="day-routines">
            {list.map((r) => (
              <li key={r.id}>
                <label className={`flex min-h-12 items-center gap-3 rounded-inner bg-slate-2 px-3.5 py-2 ${tickable ? 'cursor-pointer' : ''}`} data-testid="day-routine">
                  <input
                    type="checkbox"
                    className="check m-0 shrink-0"
                    checked={r.done}
                    disabled={!tickable}
                    onChange={(e) => void tickRoutine(r.id, date, e.target.checked)}
                    aria-label={tickable ? `Done: ${r.name}` : `${r.name}, ${r.done ? 'done' : 'not done'}`}
                  />
                  <span className={`min-w-0 flex-1 text-[17px] leading-snug ${r.done ? 'text-ash line-through decoration-1' : ''}`}>{r.name}</span>
                  <span className="shrink-0 text-[14px] font-medium whitespace-nowrap text-ember tabular-nums" data-testid="routine-xp">
                    +{xpText(routineXp(r.weight))} XP
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="col-span-2 lg:col-span-1 lg:col-start-3 lg:row-span-2 lg:row-start-1 lg:self-center">
            <WeekBars date={date} today={today} />
          </div>
        </div>
      )}
      {!tickable && past ? (
        <Link to={`/edit/day/${date}`} className="link mt-4 inline-flex min-h-11 items-center self-start" data-testid="edit-this-day">
          Edit this day
        </Link>
      ) : null}
    </section>
  );
}

