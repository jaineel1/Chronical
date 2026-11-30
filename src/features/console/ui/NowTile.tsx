import { Link } from 'react-router';
import { useDaySchedule } from '@/features/now/useDaySchedule';
import { clockTime } from '@/lib/game/calendar';
import { gameMinute, nowAndNext, type TimelineBlock } from '@/lib/schedule/schedule';
import { TileTitle } from '../bits';
import { Tile } from './Tile';

function name(b: TimelineBlock): string {
  return b.room ? `${b.title}, ${b.room}` : b.title;
}

/** Now and next: what is on, and what follows. Slate, 1x1. */
export function NowTile({ date, now, rollover, onOpen, to }: { date: string; now: Date; rollover: number; onOpen?: () => void; to?: string }) {
  const schedule = useDaySchedule(date);
  const minute = gameMinute(now, rollover);
  const { now: current, next, freeUntil } = schedule ? nowAndNext(schedule.timeline, minute) : {};
  const empty = schedule && schedule.timeline.length === 0;

  return (
    <Tile label="Open the day" onOpen={onOpen} to={to} testId="tile-now">
      <TileTitle note={clockTime(now)}>Now</TileTitle>
      {!schedule ? null : empty ? (
        <p className="m-0 text-[15px] text-chalk">
          Nothing on the clock today. <span className="text-ash">Tell Claude your timetable or plan the day.</span>
        </p>
      ) : (
        <div className="flex min-w-0 flex-col gap-2">
          <p className="m-0 line-clamp-3 font-display text-[19px] font-semibold leading-snug" data-testid="now-line">
            {current ? name(current) : freeUntil ? `Free until ${freeUntil}` : 'Done for today'}
          </p>
          {current ? <span className="text-[13px] text-ash">until {current.end}</span> : null}
          {next ? (
            <span className="line-clamp-2 text-[13px] text-ash">
              Next at {next.start}: <span className="text-chalk">{name(next)}</span>
            </span>
          ) : null}
        </div>
      )}
    </Tile>
  );
}

/** The day as blocks, oldest first, with the one on now marked. */
export function NowDetail({ date, now, rollover }: { date: string; now: Date; rollover: number }) {
  const schedule = useDaySchedule(date);
  if (!schedule) return null;
  const minute = gameMinute(now, rollover);
  const { now: current } = nowAndNext(schedule.timeline, minute);
  return (
    <div className="flex flex-col gap-4">
      {schedule.timeline.length ? (
        <ol className="m-0 flex list-none flex-col p-0">
          {schedule.timeline.map((b) => {
            const on = b.id === current?.id;
            const past = b.endMin <= minute;
            return (
              <li key={b.id} className={`flex items-baseline gap-4 border-t border-line py-3 first:border-t-0 ${past ? 'text-ash' : ''}`}>
                <span className="w-[92px] shrink-0 text-[13px] tabular-nums text-ash">
                  {b.start} to {b.end}
                </span>
                <span className="min-w-0 flex-1">
                  {name(b)}
                  {b.sub ? <span className="block text-[13px] text-ash">{b.sub}</span> : null}
                </span>
                {on ? (
                  <span className="shrink-0 rounded-full bg-chalk px-2.5 py-0.5 text-[13px] text-coal">now</span>
                ) : b.done ? (
                  <span className="shrink-0 text-[13px] text-good">done</span>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="m-0 text-ash">Nothing is scheduled today. Say "plan my day" and Claude lays the blocks out with you.</p>
      )}
      <div className="flex flex-wrap gap-3">
        <Link to="/now" className="inline-flex h-11 items-center rounded-full bg-slate-2 px-4 text-chalk no-underline">
          Open the day
        </Link>
        {schedule.entries.length === 0 ? (
          <Link to="/vault/timetable" className="inline-flex h-11 items-center rounded-full bg-slate-2 px-4 text-chalk no-underline">
            Add a timetable
          </Link>
        ) : null}
      </div>
    </div>
  );
}
