import { useNavigate } from 'react-router';
import { TileTitle } from '@/features/console/bits';
import { Tile } from '@/features/console/ui/Tile';
import { useAhead, useDayAndLevel } from './queries';

/**
 * Home: where he is on the path. The day number big, the level beside it, the running stage in one
 * line and the next checkpoint. Readable at half width (about 175px) and full width.
 */
export function JourneyTile({ date, className = '' }: { date: string; className?: string }) {
  const navigate = useNavigate();
  const ahead = useAhead(date);
  const { dayNo, level } = useDayAndLevel(date);
  if (!ahead || dayNo === undefined) return null;
  const stage = ahead.running[0];
  const stageLine = stage
    ? `${stage.program}: stage ${stage.index} of ${stage.count}, ${stage.overdue !== undefined ? `ended ${stage.overdue === 1 ? '1 day' : `${stage.overdue} days`} ago` : stage.left !== undefined ? (stage.left === 0 ? 'last day' : `${stage.left === 1 ? '1 day' : `${stage.left} days`} left`) : `day ${stage.day}`}`
    : undefined;
  return (
    <Tile label="Open Journey" onOpen={() => navigate('/journey')} className={className} testId="tile-journey">
      <TileTitle>Journey</TileTitle>
      <p className="m-0 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <span className="figure text-[34px]" data-testid="journey-day">
          Day {dayNo}
        </span>
        {level !== undefined ? (
          <span className="text-[13px] text-ash">
            Level <span data-testid="player-level">{level}</span>
          </span>
        ) : null}
      </p>
      {stageLine || ahead.next ? (
        <div className="flex flex-col gap-1 text-[13px] leading-snug">
          {stageLine ? (
            <p className={`m-0 ${stage?.overdue !== undefined ? 'text-bad' : 'text-chalk'}`} data-testid="journey-tile-stage">
              {stageLine}
            </p>
          ) : null}
          {ahead.next ? (
            <p className="m-0 text-ash" data-testid="journey-tile-next">
              Next: {ahead.next.main}, {ahead.next.when}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="m-0 text-[13px] leading-snug text-ash">Nothing ahead yet. Tell Claude about an exam or a goal with a date.</p>
      )}
    </Tile>
  );
}
