import { Link, useParams } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { useVoiceSession } from '@/features/console/sessionContext';
import { addDays } from '@/lib/dates';
import { ChevronIcon } from '@/ui/icons';
import { Button, Tile } from '@/ui/primitives';
import { lastFullWeek, mondayOf, weekLabel, type WeekReview, type WeekSection } from './build';
import { useWeek, useWeekToday } from './queries';

const NAV = 'inline-flex min-h-11 min-w-11 items-center justify-center rounded-full bg-slate-2 text-chalk no-underline hover:bg-line';

/** The line "Talk it through with Claude" sends. */
export function talkLine(w: Pick<WeekReview, 'label'>): string {
  return `Talk my week through with me: ${w.label}.`;
}

/** A Monday from the path (`/week/2026-11-23`), or undefined. Any day is moved to its Monday. */
export function weekFromPath(rest: string | undefined): string | undefined {
  const m = /^(\d{4}-\d{2}-\d{2})\/?$/.exec(rest ?? '');
  return m ? mondayOf(m[1]!) : undefined;
}

function SectionTile({ s }: { s: WeekSection }) {
  return (
    <Tile title={s.title} data-testid={`week-${s.id}`}>
      <ul className="m-0 flex list-none flex-col p-0">
        {s.lines.map((l) => (
          <li key={l} className="flex min-h-11 items-center border-b border-line py-1.5 last:border-b-0" data-testid="week-line">
            {l}
          </li>
        ))}
      </ul>
    </Tile>
  );
}

/**
 * `/week` and `/week/YYYY-MM-DD`: one Monday-to-Sunday week in numbers (default the last full one), with
 * the week before and after. Built from stored rows; "Talk it through with Claude" is there only where
 * Claude is on the page. Nothing here calls the model.
 */
export function WeekScreen() {
  const params = useParams();
  const { today, now } = useWeekToday();
  const current = mondayOf(today);
  const fromPath = weekFromPath(params['*']);
  const start = fromPath && fromPath <= current ? fromPath : lastFullWeek(today);
  useShellBar('Week', weekLabel(start));
  const w = useWeek(start, now);
  const session = useVoiceSession();
  const prev = addDays(start, -7);
  const next = addDays(start, 7);
  const lastFull = lastFullWeek(today);

  return (
    <Page wide>
      <div className="flex flex-col gap-3 pb-4" data-testid="week-page">
        <Tile tone="bone" data-testid="week-head">
          <div className="flex items-center justify-between gap-3">
            <Link to={`/week/${prev}`} className={NAV} aria-label={`Show the week of ${weekLabel(prev)}`} data-testid="week-prev">
              <ChevronIcon size={18} className="rotate-180" />
            </Link>
            <span className="text-center font-display text-[17px] font-semibold" data-testid="week-label">
              {start === current ? 'This week so far' : start === lastFull ? 'Last week' : weekLabel(start)}
            </span>
            {next <= current ? (
              <Link to={next === lastFull ? '/week' : `/week/${next}`} className={NAV} aria-label={`Show the week of ${weekLabel(next)}`} data-testid="week-next">
                <ChevronIcon size={18} />
              </Link>
            ) : (
              <span className="min-w-11" aria-hidden />
            )}
          </div>
          <p className="m-0 text-center text-[13px] text-bone-mute">{weekLabel(start)}</p>
          {w && w.checks.possible ? (
            <div className="flex flex-wrap justify-center gap-x-10 gap-y-2 pt-2">
              <div className="flex flex-col items-center">
                <span className="figure text-[34px] leading-none" data-testid="week-hit">
                  {w.checks.hit} of {w.checks.possible}
                </span>
                <span className="text-[13px] text-bone-mute">daily checks hit</span>
              </div>
              {w.weightChange !== undefined ? (
                <div className="flex flex-col items-center">
                  <span className="figure text-[34px] leading-none" data-testid="week-weight">
                    {w.weightChange > 0 ? '+' : w.weightChange < 0 ? '-' : ''}
                    {Math.abs(w.weightChange).toFixed(1)} kg
                  </span>
                  <span className="text-[13px] text-bone-mute">weight on the week before</span>
                </div>
              ) : null}
            </div>
          ) : null}
        </Tile>

        {w?.change ? (
          <Tile title="Change one thing" data-testid="week-change">
            <p className="m-0 text-[17px]">{w.change}.</p>
          </Tile>
        ) : null}

        {session && w?.sections.length ? (
          <div>
            <Button onClick={() => void session.ask(talkLine(w))} data-testid="week-talk">
              Talk it through with Claude
            </Button>
          </div>
        ) : null}

        {!w ? null : w.sections.length ? (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2" data-testid="week-sections">
            {w.sections.map((s) => (
              <SectionTile key={s.id} s={s} />
            ))}
          </div>
        ) : (
          <p className="tile m-0 p-5 text-ash" data-testid="week-empty">
            Nothing logged this week. Tell Claude your weight, sleep and what you did, and the week fills in here.
          </p>
        )}
      </div>
    </Page>
  );
}
