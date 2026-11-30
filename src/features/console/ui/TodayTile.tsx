import { Link } from 'react-router';
import { useDayLog, useRoutinesForDate, type RoutineWithLog } from '@/data/hooks';
import { routineLogRepo } from '@/data/repo';
import { PILLAR_LABEL } from '@/data/types';
import { rescoreNight } from '@/features/campfire/nightFlow';
import { useRoutineLogs } from '@/features/campfire/queries';
import { formatLongDate } from '@/lib/dates';
import { mondayOf, weekDates } from '@/lib/game/calendar';
import { formatStreak, streakFromLogs } from '@/lib/game/streaks';
import { PILLAR_BG, TileTitle, useRingOnChange } from '../bits';
import { useRecentDays } from '../queries';
import { Above, Tile } from './Tile';

const DAY_LETTER = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** The week, Monday first: each day a column filled by the share of its routines done. */
function WeekStrip({ date, tone }: { date: string; tone: 'ember' | 'dark' }) {
  const days = useRecentDays(date);
  const week = weekDates(mondayOf(date));
  const share = new Map((days ?? []).map((d) => [d.date, d.routines]));
  const ink = tone === 'ember' ? 'bg-ember-ink' : 'bg-chalk';
  const track = tone === 'ember' ? 'bg-ember-ink/15' : 'bg-line';
  const label = week
    .map((d, i) => {
      const s = share.get(d);
      return `${DAY_LETTER[i]} ${d > date ? 'to come' : s === undefined ? 'nothing scheduled' : `${Math.round(s * 100)}%`}`;
    })
    .join(', ');
  return (
    <div role="img" aria-label={`This week: ${label}`} className="flex items-end gap-1.5" data-testid="week-strip">
      {week.map((d, i) => {
        const s = share.get(d);
        const future = d > date;
        const today = d === date;
        return (
          <span key={d} className="flex flex-col items-center gap-1">
            <span
              className={`relative block h-11 w-[18px] overflow-hidden rounded-full ${future ? `border border-dashed ${tone === 'ember' ? 'border-ember-ink/35' : 'border-line'}` : track} ${today ? (tone === 'ember' ? 'outline-2 outline-offset-2 outline-ember-ink' : 'outline-2 outline-offset-2 outline-chalk') : ''}`}
            >
              {!future && s !== undefined ? (
                <span
                  className={`hs-grow absolute inset-x-0 bottom-0 block rounded-full ${ink}`}
                  style={{
                    height: `${Math.max(s > 0 ? 18 : 0, s * 100)}%`,
                    transformOrigin: 'bottom',
                  }}
                />
              ) : null}
            </span>
            <span className={`text-[12px] leading-none ${today ? 'font-semibold' : 'opacity-75'}`}>{DAY_LETTER[i]}</span>
          </span>
        );
      })}
    </div>
  );
}

/** The one ember tile: today's routines and how many are done, and the week. 2x1. */
export function TodayTile({ date, onOpen }: { date: string; onOpen(): void }) {
  const routines = useRoutinesForDate(date);
  const scheduled = (routines ?? []).filter((r) => r.scheduledToday);
  const done = scheduled.filter((r) => r.log?.done).length;
  const ring = useRingOnChange(routines ? done : undefined);
  const weekday = formatLongDate(date).split(',')[0];
  const open = scheduled.filter((r) => !r.log?.done);
  const shown = [...open, ...scheduled.filter((r) => r.log?.done)].slice(0, 5);

  return (
    <Tile tone="ember" label="Open today's routines" onOpen={onOpen} className={`col-span-2 ${ring}`} testId="tile-today">
      <TileTitle tone="ember" note={weekday}>
        Today
      </TileTitle>
      <div className="flex items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          {!routines ? null : scheduled.length ? (
            <>
              <span className="figure text-[56px]" data-testid="today-done">
                {done}
                <span className="text-[34px] opacity-60"> of {scheduled.length}</span>
              </span>
              <span className="text-[13px]">{done === scheduled.length ? 'Every routine is done' : `done, ${open.length} to go`}</span>
            </>
          ) : (
            <>
              <span className="figure text-[34px]">Rest day</span>
              <span className="text-[13px]">No routine is scheduled today</span>
            </>
          )}
        </div>
        <WeekStrip date={date} tone="ember" />
      </div>
      {shown.length ? (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Today's routines">
          {shown.map(({ routine, log }) => (
            <li
              key={routine.id}
              className={`max-w-full truncate rounded-full px-3 py-1 text-[13px] ${log?.done ? 'bg-ember-ink text-ember' : 'border border-ember-ink/40'}`}
            >
              {log?.done ? 'Done: ' : ''}
              {routine.name}
            </li>
          ))}
          {scheduled.length > shown.length ? <li className="px-1 py-1 text-[13px]">and {scheduled.length - shown.length} more</li> : null}
        </ul>
      ) : null}
    </Tile>
  );
}

export const SETUP_OPENERS = ['Set my goals', 'Build my routines', 'Plan my week'] as const;

/** The ember tile when there is nothing to play yet: set the game up by talking. */
export function SetupTile({ onOpener }: { onOpener(line: string): void }) {
  return (
    <Tile tone="ember" label="Set up the game" className="col-span-2" testId="tile-setup">
      <TileTitle tone="ember">Set up the game</TileTitle>
      <p className="m-0 max-w-[40ch] font-display text-[22px] font-semibold leading-snug">
        No routines and no goals yet. Tell Claude what you want and build them together.
      </p>
      <Above className="flex flex-wrap gap-2">
        {SETUP_OPENERS.map((o, i) => (
          <button
            key={o}
            type="button"
            onClick={() => onOpener(o)}
            className={`h-11 cursor-pointer rounded-full px-4 text-[15px] ${i === 0 ? 'border-0 bg-ember-ink text-ember' : 'border border-ember-ink/45 bg-transparent text-ember-ink'}`}
            data-testid="setup-opener"
          >
            {o}
          </button>
        ))}
      </Above>
    </Tile>
  );
}

/** Today's routines to tick, with streaks, and the week. */
export function TodayDetail({ date, closed }: { date: string; closed: boolean }) {
  const routines = useRoutinesForDate(date);
  const logs = useRoutineLogs();
  const log = useDayLog(date);
  if (!routines || !logs) return null;
  const scheduled = routines.filter((r) => r.scheduledToday);
  const rest = routines.filter((r) => !r.scheduledToday);
  const isClosed = closed || !!log?.closedAt;

  async function toggle(id: string, next: boolean) {
    await routineLogRepo.set(id, date, next);
    if (isClosed) await rescoreNight(date);
  }

  const row = ({ routine, log: rl }: RoutineWithLog) => {
    const streak = streakFromLogs(routine, logs, date, {
      todayPending: !isClosed,
    });
    return (
      <li key={routine.id} className="border-t border-line first:border-t-0">
        <label className="flex min-h-[52px] cursor-pointer items-center gap-3 py-2">
          <input
            type="checkbox"
            className="check"
            checked={!!rl?.done}
            onChange={(e) => void toggle(routine.id, e.target.checked)}
          />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className={rl?.done ? 'text-ash line-through decoration-1' : ''}>{routine.name}</span>
            <span className="flex items-center gap-1.5 text-[13px] text-ash">
              <i className={`inline-block h-2 w-2 rounded-full ${PILLAR_BG[routine.pillar]}`} aria-hidden="true" />
              {PILLAR_LABEL[routine.pillar]}, weight {routine.weight}
              {routine.window ? `, ${routine.window}` : ''}
            </span>
          </span>
          {streak > 0 ? <span className="shrink-0 text-[13px] text-ash">{formatStreak(streak)}</span> : null}
        </label>
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="tile-ember flex items-center justify-between gap-4 p-4">
        <span className="flex flex-col">
          <span className="figure text-[34px]">
            {scheduled.filter((r) => r.log?.done).length} of {scheduled.length}
          </span>
          <span className="text-[13px]">done today</span>
        </span>
        <WeekStrip date={date} tone="ember" />
      </div>
      {scheduled.length ? (
        <ul className="m-0 flex list-none flex-col p-0" data-testid="today-routines">
          {scheduled.map(row)}
        </ul>
      ) : (
        <p className="m-0 text-ash">Nothing is scheduled today. Say "build my routines" and Claude sets them up with you.</p>
      )}
      {rest.length ? (
        <>
          <h3 className="m-0 font-display text-[17px] font-semibold">Not today</h3>
          <ul className="m-0 flex list-none flex-col p-0 text-ash">{rest.map(row)}</ul>
        </>
      ) : null}
      <Link to="/campfire" className="inline-flex h-11 items-center self-start rounded-full bg-slate-2 px-4 text-chalk no-underline">
        Open the Campfire
      </Link>
    </div>
  );
}
