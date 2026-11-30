import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router';
import { datedRepo } from '@/data/datedRepo';
import { useProfile } from '@/data/hooks';
import { pageRepo } from '@/data/pageRepo';
import { trackerRepo } from '@/data/trackerRepo';
import type { AreaId } from '@/data/types';
import { DEFAULT_ROLLOVER_HOUR, todayKey } from '@/lib/dates';
import { useGoals } from '@/features/editors/queries';
import { useActiveRoutines } from '@/features/morning/queries';
import { areasSet, coverage, type AreaCoverage } from '@/lib/game/areas';
import { TileTitle, plural, useRingOnChange } from '../bits';
import { areaLinks, type AreaLink } from './areaLinks';
import { Sheet } from './Sheet';
import { Tile } from './Tile';

/** The line a tap sends to Claude to start the talk about an area. */
export const AREA_LINE: Record<AreaId, string> = {
  body: "Let's work on my body",
  looks: "Let's work on my looks",
  mind: "Let's work on my mind",
  learning: "Let's work on my learning",
  work: "Let's work on my work",
  money: "Let's work on my money",
  people: "Let's work on the people in my life",
  fun: "Let's work on fun and rest",
  attention: "Let's work on my attention",
  home: "Let's work on home and admin",
  direction: "Let's work on my direction",
};

function useCoverage(): AreaCoverage[] | undefined {
  const goals = useGoals();
  const routines = useActiveRoutines();
  if (!goals || !routines) return undefined;
  return coverage(goals, routines);
}

/** Trackers, pages and the next dated item per area, read when the sheet is open. */
function useAreaLinks(on: boolean): Map<AreaId, AreaLink[]> | undefined {
  const profile = useProfile();
  const today = todayKey(profile?.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR);
  return useLiveQuery(async () => {
    if (!on) return undefined;
    const [trackers, pages, dated] = await Promise.all([trackerRepo.list(), pageRepo.list(), datedRepo.list({ open: true })]);
    return areaLinks({ trackers, pages, dated, today });
  }, [on, today]);
}

const isSet = (c: AreaCoverage) => c.goals.length > 0 || c.routines.length > 0;

/** A filled dot for an area with something set, a hollow ring for one with nothing: shape, not only colour. */
function Mark({ set }: { set: boolean }) {
  return <i className={`inline-block h-2 w-2 shrink-0 rounded-full ${set ? 'bg-chalk' : 'border border-ash'}`} aria-hidden="true" />;
}

/**
 * Life areas: the eleven areas at a glance, each set or empty, and how many have something. Slate, 2x1.
 * Areas are not pillars, so no pillar colours. Opens its own sheet; a line from it starts the talk.
 */
export function AreasTile({ onTalk, className = '', openSignal }: { onTalk(line: string): void; className?: string; /** Changes to open the sheet (from More). */ openSignal?: number }) {
  const rows = useCoverage();
  const [open, setOpen] = useState(false);
  const links = useAreaLinks(open);
  const n = rows ? areasSet(rows) : 0;
  const ring = useRingOnChange(rows ? n : undefined);
  useEffect(() => {
    if (openSignal) setOpen(true);
  }, [openSignal]);
  return (
    <>
      <Tile label="Open life areas" onOpen={() => setOpen(true)} className={`${ring} ${className}`} testId="tile-areas">
        <TileTitle note={rows ? `${n} of ${rows.length} set` : undefined}>Life areas</TileTitle>
        {rows ? (
          <>
            <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" data-testid="areas-glance">
              {rows.map((c) => (
                <li
                  key={c.area.id}
                  className={`inline-flex items-center gap-1.5 rounded-chip px-2.5 py-1 text-[13px] border ${isSet(c) ? 'border-transparent bg-slate-2 text-chalk' : 'border-dashed border-line text-ash'}`}
                  data-set={isSet(c) ? 'yes' : 'no'}
                  data-testid={`area-${c.area.id}`}
                >
                  <Mark set={isSet(c)} />
                  {c.area.label}
                  <span className="sr-only">{isSet(c) ? ', set' : ', nothing set'}</span>
                </li>
              ))}
            </ul>
            {n < rows.length ? (
              <p className="m-0 text-[13px] text-ash">{n === 0 ? 'Pick an area and set it up with Claude.' : `${plural(rows.length - n, 'area')} with nothing set. Open one to start.`}</p>
            ) : null}
          </>
        ) : null}
      </Tile>
      {open && rows ? (
        <Sheet title="Life areas" note={`${n} of ${rows.length} set`} onClose={() => setOpen(false)} testId="detail-areas">
          <AreasDetail
            rows={rows}
            links={links}
            onTalk={(line) => {
              setOpen(false);
              // After the sheet has closed and handed focus back, so the talk can take it.
              setTimeout(() => onTalk(line), 0);
            }}
          />
        </Sheet>
      ) : null}
    </>
  );
}

/** Per area: its goals and routines by name, and a button that starts the talk about it. */
export function AreasDetail({ rows, links, onTalk }: { rows: AreaCoverage[]; links?: Map<AreaId, AreaLink[]>; onTalk(line: string): void }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-ash">Every goal and routine sits in one area. Claude asks about the empty ones, one at a time; say "not now" and it waits two weeks.</p>
      {rows.map((c) => {
        const set = isSet(c);
        return (
          <section key={c.area.id} className="tile flex flex-col gap-2 p-4" aria-label={c.area.label} data-testid={`area-detail-${c.area.id}`}>
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="m-0 flex min-w-0 items-center gap-2 font-display text-[17px] font-semibold leading-tight">
                <Mark set={set} />
                {c.area.label}
              </h3>
              <span className="min-w-0 truncate text-right text-[13px] text-ash">
                {set ? [c.goals.length ? plural(c.goals.length, 'goal') : '', c.routines.length ? plural(c.routines.length, 'routine') : ''].filter(Boolean).join(', ') : 'nothing set'}
              </span>
            </div>
            <p className="m-0 text-[13px] text-ash">{c.area.scope}</p>
            {links?.get(c.area.id)?.length ? (
              <p className="m-0 flex flex-wrap items-center text-[13px]" data-testid={`area-links-${c.area.id}`}>
                {links.get(c.area.id)!.map((l, i, all) => (
                  <span key={l.key} className="inline-flex items-center">
                    <Link to={l.to} className={`link inline-flex min-h-11 items-center ${l.late ? 'text-bad' : ''}`} data-testid={`area-link-${l.key}`}>
                      {l.text}
                    </Link>
                    {i < all.length - 1 ? <span className="text-ash whitespace-pre">, </span> : null}
                  </span>
                ))}
              </p>
            ) : null}
            {set ? (
              <ul className="m-0 flex list-none flex-col p-0">
                {c.goals.map((g) => (
                  <li key={g.id} className="flex items-baseline gap-3 border-t border-line py-2 first:border-t-0">
                    <span className="w-14 shrink-0 text-[13px] text-ash">Goal</span>
                    <span className="min-w-0 break-words">{g.title}</span>
                  </li>
                ))}
                {c.routines.map((r) => (
                  <li key={r.id} className="flex items-baseline gap-3 border-t border-line py-2 first:border-t-0">
                    <span className="w-14 shrink-0 text-[13px] text-ash">Routine</span>
                    <span className="min-w-0 break-words">{r.name}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            <button
              type="button"
              onClick={() => onTalk(AREA_LINE[c.area.id])}
              className="inline-flex min-h-11 cursor-pointer items-center self-start rounded-full border-0 bg-slate-2 px-4 text-left text-chalk"
              data-testid={`area-talk-${c.area.id}`}
            >
              {set ? `Talk about ${c.area.label.toLowerCase()}` : `Set up ${c.area.label.toLowerCase()} with Claude`}
            </button>
          </section>
        );
      })}
    </div>
  );
}

