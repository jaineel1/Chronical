import { Link, useLocation, useNavigate } from 'react-router';
import { usePillars, useProfile } from '@/data/hooks';
import { useNow } from '@/features/campfire/parts';
import { MoreMenu } from '@/features/console/MoreMenu';
import { useVoiceSession } from '@/features/console/sessionContext';
import { useDayAndLevel } from '@/features/journey/queries';
import { DEFAULT_ROLLOVER_HOUR, todayKey } from '@/lib/dates';
import { playerSummary } from '@/lib/game/xp';
import { ChevronIcon } from '@/ui/icons';
import { dayEyebrow, dayHeading, dayNeighbours, dayPath, parseDayRoute } from './dayRoute';
import { levelXp } from './xp';

const SQUARE = 'grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-inner border border-line bg-transparent text-chalk no-underline disabled:cursor-default disabled:opacity-40 lg:h-12 lg:w-12';

/** Day number, level and the progress to the next level, as Home's Journey tile has them, in XP. */
function Level() {
  const profile = useProfile();
  const pillars = usePillars();
  const rollover = profile?.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const now = useNow(60_000);
  const { dayNo } = useDayAndLevel(todayKey(rollover, now));
  if (!profile || !pillars || dayNo === undefined) return <div className="min-w-0 flex-1" />;
  const xp = levelXp(playerSummary(pillars).points);
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5 lg:w-[270px] lg:flex-none" data-testid="day-level">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-[14px] leading-tight">
        <span className="font-semibold whitespace-nowrap" data-testid="day-level-text">
          Day {dayNo} · Level {xp.level}
        </span>
        <span className="whitespace-nowrap text-ash tabular-nums" data-testid="day-xp">
          {xp.current} / {xp.span} XP
        </span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-line" role="img" aria-label={`${xp.current} of ${xp.span} XP to level ${xp.level + 1}`}>
        <div className="h-full rounded-full bg-ember" style={{ width: `${Math.round(xp.share * 100)}%` }} data-testid="day-xp-bar" />
      </div>
    </div>
  );
}

/**
 * The header of the Day place, in place of the shell's title row: the day in view with arrows where the
 * screen has a per-day view (/now, /food), then the level and the two buttons Home has (the "..." menu
 * and the avatar to You). The day lives in the URL.
 */
export function DayHeader() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const profile = useProfile();
  const session = useVoiceSession();
  const rollover = profile?.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const now = useNow(60_000);
  const today = todayKey(rollover, now);
  const { screen, date: routed } = parseDayRoute(pathname);
  const date = routed ?? today;
  const nb = screen ? dayNeighbours(screen, date, today) : undefined;
  const go = (d: string) => screen && navigate(dayPath(screen, d, today));
  const name = profile?.displayName.trim() ?? '';

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3" data-testid="day-header">
      <div className="flex min-w-0 items-center gap-3">
        {nb ? (
          <button type="button" onClick={() => go(nb.prev)} aria-label="Previous day" className={SQUARE} data-testid="day-prev">
            <span className="inline-flex rotate-180">
              <ChevronIcon size={20} />
            </span>
          </button>
        ) : null}
        <div className="flex min-w-0 flex-col gap-0.5" data-date={date}>
          <span className="text-[13px] leading-none font-medium tracking-[0.08em] whitespace-nowrap text-ash uppercase" data-testid="day-eyebrow">
            {dayEyebrow(date, today)}
          </span>
          <span className="font-display text-[28px] leading-[1.1] font-semibold tracking-[-0.01em] whitespace-nowrap lg:text-[34px]" data-testid="day-heading">
            {dayHeading(date)}
          </span>
        </div>
        {nb ? (
          <button type="button" onClick={() => nb.next && go(nb.next)} disabled={nb.next === null} aria-label="Next day" className={SQUARE} data-testid="day-next">
            <ChevronIcon size={20} />
          </button>
        ) : null}
      </div>

      <div className="flex w-full min-w-0 items-center gap-2.5 lg:w-auto lg:gap-3">
        <Level />
        {session ? (
          <MoreMenu
            freshStart={session.freshStart}
            onFresh={() => navigate('/', { state: { talk: true } })}
            clearTalk={session.turns.length ? session.clearTalk : undefined}
            onCleared={() => navigate('/', { state: { talk: true } })}
            buttonClass="rounded-inner"
          />
        ) : null}
        <Link
          to="/you"
          aria-label={name ? `${name}: open You` : 'Open You'}
          className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-chalk font-display text-[17px] font-semibold text-bone-ink no-underline"
          data-testid="day-avatar"
        >
          {(name[0] ?? 'Y').toUpperCase()}
        </Link>
      </div>
    </div>
  );
}
