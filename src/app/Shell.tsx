import { lazy, Suspense } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { useShellContext } from './shellContext';
import { useProfile } from '@/data/hooks';
import { useSyncState } from '@/data/syncState';
import { dayNumber, formatLongDate, todayKey } from '@/lib/dates';
import { useHostSaveState } from '@/data/hostSaveState';
import { isHosted } from '@/lib/claude/host';
import { BookOpenIcon, CalendarDayIcon, CoreIcon, GridIcon, MapIcon, SunIcon } from '@/ui/icons';
import { DayHeader } from '@/features/day/DayHeader';
import { HubStrip } from './HubStrip';
import { placeOf, places, type PlaceId } from './places';

type NavIcon = typeof MapIcon;

/** The five places: Home's icon is the core where Claude is on the page, the sun where Home is the letter. */
function navItems(hosted: boolean): { id: PlaceId; to: string; label: string; Icon: NavIcon }[] {
  const icon: Record<PlaceId, NavIcon> = {
    home: hosted ? CoreIcon : SunIcon,
    day: CalendarDayIcon,
    journey: MapIcon,
    brain: BookOpenIcon,
    more: GridIcon,
  };
  return places(hosted).map((p) => ({ id: p.id, to: p.to, label: p.label, Icon: icon[p.id] }));
}

/**
 * The save strip's one line: the first sentence of what went wrong, without its bracketed detail, so it
 * fits in two lines on a phone. The whole story and the way out live in Vault, Data.
 */
export function saveProblem(message: string): string {
  const plain = message.replace(/\s*\([^)]*\)/g, '').trim();
  const first = plain.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? plain;
  return first.charAt(0).toLowerCase() + first.slice(1);
}

const VoiceDock = lazy(() => import('@/features/console/VoiceDock').then((m) => ({ default: m.VoiceDock })));

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Morning',
  '/campfire': 'Night',
  '/upcoming': 'Coming up',
  '/journey': 'Journey',
  '/trackers': 'Trackers',
  '/notebook': 'Notebook',
  '/cards': 'Cards',
  '/read': "Claude's read",
  '/more': 'More',
  '/you': 'You',
  '/map': 'Map',
  '/people': 'People',
  '/progress': 'Progress',
  '/now': 'Now',
  '/web': 'Mind web',
  '/morning': 'Morning',
  '/vault': 'Vault',
};

/**
 * The frame every screen sits in: a compact top row (title and meta), a floating bar on phones and
 * a rail of round icon buttons on wide screens. Content scrolls under the floating bar's inset, never
 * behind it. Screens set the top row's text with `useShellBar`.
 */
export function Shell() {
  const { bar, header } = useShellContext();
  const profile = useProfile();
  const location = useLocation();
  const sync = useSyncState();
  const hostSave = useHostSaveState();
  const hosted = isHosted();
  const items = navItems(hosted);
  const place = placeOf(location.pathname, hosted);
  // The claude.ai build floats Claude's orb (VoiceDock) bottom right wherever the conversation is not on
  // screen; it opens the conversation in place. Home on a wide screen has the column instead (the dock
  // hides itself there), so this only reserves room.
  const dock = hosted && !location.pathname.startsWith('/onboarding');
  const onData = location.pathname === '/vault/data';

  const routeTitle = ROUTE_TITLES[location.pathname] ?? (location.pathname.startsWith('/edit') ? 'Edit' : 'Chronicle');
  const title = bar?.title ?? routeTitle;
  const defaultMeta = profile?.startedAt ? `Day ${dayNumber(profile.startedAt, profile.settings.rolloverHour)}` : formatLongDate(todayKey());
  const meta = bar?.meta ?? defaultMeta;
  // A screen's own header node wins; the Day place draws its day header on every one of its screens.
  const headerNode = header ?? (place === 'day' ? <DayHeader /> : null);

  return (
    <div className={`flex min-h-dvh bg-coal text-chalk ${dock ? 'dock-room' : ''}`}>
      <div className="flex min-h-dvh min-w-0 flex-1 flex-col">
        {headerNode ? (
          <header className="px-4 pt-[calc(env(safe-area-inset-top)+16px)] pb-3 lg:px-8 lg:pt-7 lg:pb-4" data-testid="shell-header">
            {headerNode}
          </header>
        ) : (
          <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-4 pt-[calc(env(safe-area-inset-top)+16px)] pb-2 lg:px-8 lg:pt-7 lg:pb-3">
            <span className="min-w-0 font-display text-[22px] leading-[1.2] font-semibold tracking-[-0.01em]">{title}</span>
            {meta ? <span className="shrink-0 text-[13px] text-ash">{meta}</span> : null}
          </header>
        )}
        <HubStrip pathname={location.pathname} hosted={hosted} />
        {sync.linked && sync.error && location.pathname !== '/sync' && location.pathname !== '/vault/sync' ? (
          <Link to="/sync" className="mx-4 mb-1 line-clamp-2 rounded-inner bg-slate px-4 py-2.5 text-[14px] text-bad no-underline lg:mx-8" data-testid="sync-failed">
            Sync failed: {sync.error}
          </Link>
        ) : null}

        {hostSave.error ? (
          <p className="mx-4 mt-0 mb-1 rounded-inner bg-slate px-4 py-2.5 text-[14px] leading-snug lg:mx-8" role="status" data-testid="host-save-failed">
            <span className="text-bad">Not saved: {saveProblem(hostSave.error)}</span>
            {onData ? null : (
              <>
                {' '}
                <Link to="/vault/data" className="link whitespace-nowrap">
                  Open Vault, Data
                </Link>
              </>
            )}
          </p>
        ) : null}

        {hosted ? (
          <Suspense fallback={null}>
            <VoiceDock />
          </Suspense>
        ) : null}

        {/* Room under the last row for the floating bar, and for Claude's pill above it where it floats. */}
        <main
          className={`flex min-h-0 flex-1 flex-col ${
            dock ? 'pb-[calc(env(safe-area-inset-bottom)+164px)] lg:pb-24' : 'pb-[calc(env(safe-area-inset-bottom)+96px)] lg:pb-10'
          }`}
        >
          <Outlet />
        </main>

        {/* Phone: the floating bar */}
        <nav
          aria-label="Main"
          className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+12px)] z-20 flex h-16 items-center gap-1 rounded-full bg-slate-2 px-2 lg:hidden"
        >
          {items.map(({ id, to, label, Icon }) => {
            const isActive = id === place;
            return (
              <Link
                key={id}
                to={to}
                aria-current={isActive ? 'page' : undefined}
                className={`flex h-12 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-[11px] leading-none no-underline transition-colors ${
                  isActive ? 'bg-chalk font-medium text-bone-ink' : 'text-ash active:bg-line'
                }`}
                data-testid={`nav-${id}`}
              >
                <Icon size={22} />
                <span>{label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
      {/* Desktop rail: after the content in the source, so focus reaches it last; drawn first. */}
      <nav aria-label="Main" className="sticky top-0 order-first hidden h-dvh w-[104px] shrink-0 flex-col items-center gap-1 overflow-y-auto pt-6 pb-5 lg:flex">
        <span className="mb-5 font-display text-[17px] font-semibold tracking-[-0.01em] text-chalk">Chronicle</span>
        {items.map(({ id, to, label, Icon }) => {
          const isActive = id === place;
          return (
            <Link
              key={id}
              to={to}
              aria-current={isActive ? 'page' : undefined}
              className={`group flex w-[88px] flex-col items-center gap-1 py-1 text-[12px] no-underline ${isActive ? 'text-chalk' : 'text-ash hover:text-chalk'}`}
              data-testid={`nav-${id}`}
            >
              <span
                className={`grid h-11 w-11 place-items-center rounded-full transition-colors ${
                  isActive ? 'bg-chalk text-bone-ink' : 'bg-transparent group-hover:bg-slate-2'
                }`}
              >
                <Icon size={22} />
              </span>
              <span>{label}</span>
            </Link>
          );
        })}
        <div className="mt-auto flex flex-col items-center gap-1.5 pt-4 text-center text-[12px] leading-[1.35] text-ash" data-testid="save-state">
          <span aria-hidden="true" className={`h-2 w-2 rounded-full ${hostSave.active ? 'bg-good' : 'bg-line'}`} />
          <span>
            {hostSave.active ? 'Saved' : 'Local'}
            <br />
            {hostSave.active ? 'to Claude' : 'first'}
          </span>
        </div>
      </nav>
    </div>
  );
}

/** Standard page body: gutter padding, 12px between tiles, optional max width on desktop. */
export function Page({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return <div className={`flex w-full flex-col gap-3 px-4 pt-2 pb-4 lg:px-8 lg:pt-3 ${wide ? '' : 'lg:max-w-[800px]'}`}>{children}</div>;
}
