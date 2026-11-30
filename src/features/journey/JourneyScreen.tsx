import { useState } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { dayShort } from '@/features/upcoming/when';
import { useToday } from '@/features/trackers/queries';
import { WEEKS_PAGE } from './lib/soFar';
import { useAhead, useDayAndLevel, useSoFar } from './queries';
import { AheadPath } from './ui/AheadPath';
import { SoFarPath } from './ui/SoFarPath';

/** Ahead and So far, as two links: each view has its own address, so Back works and a view can be shared. */
function ViewSwitch({ soFar }: { soFar: boolean }) {
  const item = (to: string, label: string, on: boolean) => (
    <Link
      to={to}
      replace
      aria-current={on ? 'page' : undefined}
      className={`flex h-11 min-w-[104px] flex-1 items-center justify-center rounded-full px-4 text-[15px] no-underline sm:flex-none ${on ? 'bg-chalk font-medium text-bone-ink' : 'text-ash-2 hover:text-chalk'}`}
      data-testid={`journey-view-${to === '/journey' ? 'ahead' : 'sofar'}`}
    >
      {label}
    </Link>
  );
  return (
    <nav aria-label="Journey view" className="raised flex self-start rounded-full bg-slate-2 p-1 max-sm:self-stretch">
      {item('/journey', 'Ahead', !soFar)}
      {item('/journey/so-far', 'So far', soFar)}
    </nav>
  );
}

function Ahead({ today, dayNo }: { today: string; dayNo?: number }) {
  const view = useAhead(today);
  if (!view) return null;
  return <AheadPath view={view} dayNo={dayNo} />;
}

function SoFar({ today, dayNo }: { today: string; dayNo?: number }) {
  const [weeks, setWeeks] = useState(WEEKS_PAGE);
  const view = useSoFar(today, weeks);
  if (!view) return null;
  return <SoFarPath view={view} todayLabel={`Today, ${dayShort(today)}`} dayNo={dayNo} onMore={() => setWeeks((w) => w + WEEKS_PAGE)} />;
}

/**
 * `/journey`: his path. One line down the left with nodes on it: Ahead runs from today into the
 * future (stages, dates, targets), So far from today back to Day 1 (chapters, weeks, what happened).
 * Reads everything, writes nothing, and never calls the model.
 */
export function JourneyScreen() {
  const today = useToday();
  const { dayNo } = useDayAndLevel(today);
  const location = useLocation();
  const soFar = /\/journey\/so-far\/?$/.test(location.pathname);
  // The day number sits on the Today node, so the top row stays the title alone.
  useShellBar('Journey');
  return (
    <Page>
      <div className="flex w-full max-w-[720px] flex-col gap-6 pb-4" data-testid="journey">
        <ViewSwitch soFar={soFar} />
        <Routes>
          <Route path="so-far" element={<SoFar today={today} dayNo={dayNo} />} />
          <Route path="*" element={<Ahead today={today} dayNo={dayNo} />} />
        </Routes>
      </div>
    </Page>
  );
}
