import { Link, useNavigate } from 'react-router';
import { TileTitle, plural } from '@/features/console/bits';
import { Above, Tile } from '@/features/console/ui/Tile';
import { useToday, useTrackerSummaries } from './queries';
import { Sparkline } from './ui/Sparkline';
import { TONE_CLASS, cellFacts } from './ui/facts';

/** The tile shows this many trackers, the most recently updated. */
export const TILE_TRACKERS = 4;

/** Home: the few most active trackers as small lines. Nothing with no trackers. */
export function TrackersTile({ className }: { className?: string }) {
  const today = useToday();
  const all = useTrackerSummaries(today, { recentOnly: true });
  const navigate = useNavigate();
  if (!all?.length) return null;
  const shown = all.slice(0, TILE_TRACKERS);
  return (
    <Tile label="Open Trackers" onOpen={() => navigate('/trackers')} className={className} testId="tile-trackers">
      <TileTitle note={plural(all.length, 'tracker')}>Trackers</TileTitle>
      <Above>
        <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0 lg:grid-cols-4">
          {shown.map((s) => {
            const f = cellFacts(s, today);
            return (
              <li key={s.tracker.id} className="min-w-0">
                <Link
                  to={`/trackers/${s.tracker.id}`}
                  className="flex min-h-11 flex-col gap-1 rounded-inner py-1 text-chalk no-underline"
                  data-testid="tile-tracker"
                >
                  <span className="sr-only">{f.spoken}</span>
                  <span aria-hidden="true" className="flex flex-col gap-1">
                    <span className="truncate text-[13px] text-ash">{s.tracker.name}</span>
                    <span className="flex items-baseline gap-1.5">
                      <span className="figure text-[22px]">{f.figure}</span>
                      {f.unit ? <span className="text-[13px] text-ash">{f.unit}</span> : null}
                      {f.figureNote ? <span className="text-[13px] text-ash">{f.figureNote}</span> : null}
                    </span>
                    {f.change ? <span className={`text-[12px] leading-snug ${TONE_CLASS[f.tone]}`}>{f.change}</span> : null}
                    <Sparkline values={f.spark} target={s.tracker.sum ? undefined : s.tracker.target} width={120} height={28} className="text-chalk" />
                    {f.pace ? <span className="text-[12px] leading-snug text-ash">{f.pace}</span> : null}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Above>
    </Tile>
  );
}
