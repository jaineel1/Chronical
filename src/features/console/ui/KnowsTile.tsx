import { useState } from 'react';
import { Link } from 'react-router';
import { useProfile } from '@/data/hooks';
import type { GuidePick, GuidePickStatus, Profile, WebNode } from '@/data/types';
import { bookRepo } from '@/features/editors/lib/repos';
import { treeMeta } from '@/features/editors/lib/people';
import { usePeople } from '@/features/people/queries';
import { useWebGraph } from '@/features/web/queries';
import { Button } from '@/ui/primitives';
import { formatShortDate, todayKey } from '@/lib/dates';
import { emptyGuide, guideAreas, hasGuide, nextMoves, picksByKind, setPickStatus } from '@/lib/game/guide';
import { rankNodes } from '@/lib/web/excerpt';
import { writeGuide } from '../commands';
import { useBookTitles } from '../queries';
import { TileTitle, plural, useRingOnChange } from '../bits';
import { Above, Tile } from './Tile';

function oneLine(text: string, max: number): string {
  const flat = text
    .replace(/[#*_>`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return flat.length > max ? `${flat.slice(0, max).trimEnd()}...` : flat;
}

/** "Show all" lists at most this many facts, newest first. */
const ALL_FACTS = 300;

/** The newest facts across the web, newest first. */
export function lastFacts(nodes: readonly WebNode[], n: number): { label: string; type: string; date: string; text: string }[] {
  return nodes
    .flatMap((node) =>
      node.facts.map((f, i) => ({
        label: node.label,
        type: node.type,
        date: f.date,
        text: f.text,
        order: i,
      })),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || b.order - a.order)
    .slice(0, n)
    .map(({ order: _order, ...f }) => f);
}

/** The line the empty tile sends: Claude writes its first read. */
export const READ_LINE = 'Read my whole life and tell me my next moves';
/** The line the sheet sends to bring the read up to date. */
export const UPDATE_READ_LINE = 'Update your read of my life and my next moves.';

function writtenOn(iso: string): string {
  const day = todayKey(0, new Date(iso));
  return day === todayKey(0) ? 'today' : formatShortDate(day);
}

/** Claude's read: the overall read and the top three next moves, or an invitation to write the first. Slate, 2x1. */
export function KnowsTile({ onOpen, to, onTalk, className = '' }: { onOpen?: () => void; to?: string; onTalk(line: string): void; className?: string }) {
  const profile = useProfile();
  const guide = profile?.guide;
  const filled = hasGuide(guide);
  const moves = filled ? nextMoves(guide, 3) : [];
  const ring = useRingOnChange(profile === undefined ? undefined : (guide?.at ?? ''));
  return (
    <Tile label="Open Claude's read" onOpen={onOpen} to={to} className={`${ring} ${className}`} testId="tile-knows">
      <TileTitle note={filled ? `written ${writtenOn(guide.at)}` : undefined}>Claude's read</TileTitle>
      {profile === undefined ? null : filled ? (
        <>
          {guide.overall.trim() ? (
            <p className="m-0 line-clamp-2 break-words leading-snug" data-testid="read-overall">
              {guide.overall}
            </p>
          ) : null}
          {moves.length ? (
            <ol className="m-0 flex list-none flex-col p-0" data-testid="read-moves">
              {moves.map((m) => (
                <li key={m.area} className="flex min-w-0 items-baseline gap-3 border-t border-line py-2 text-[13px] first:border-t-0">
                  <span className="w-[72px] shrink-0 text-ash">{m.label}</span>
                  <span className="min-w-0 line-clamp-2 break-words">{m.next}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="m-0 text-[13px] text-ash">No next moves yet. Open it to ask for them.</p>
          )}
        </>
      ) : (
        <>
          <p className="m-0 text-[13px] leading-snug text-ash">
            Claude keeps its own read of your life here: where each area stands, the next move in each, and what it recommends.
          </p>
          <Above>
            <Button variant="outline" onClick={() => onTalk(READ_LINE)} data-testid="read-ask">
              Ask for my read
            </Button>
          </Above>
        </>
      )}
    </Tile>
  );
}

function setStatus(id: string, status: GuidePickStatus) {
  return writeGuide((g) => setPickStatus(g ?? emptyGuide(new Date().toISOString()), id, status));
}

function PickRow({ pick, inBooks }: { pick: GuidePick; inBooks: boolean }) {
  const [added, setAdded] = useState(false);
  const titleKey = pick.title.trim().toLowerCase().replace(/\s+/g, ' ');
  return (
    <li className="flex flex-col gap-2 border-t border-line py-3 first:border-t-0" data-testid={`pick-${pick.id}`} data-status={pick.status}>
      <span className="flex min-w-0 items-baseline justify-between gap-3">
        <span className="min-w-0 break-words">
          {pick.title}
          {pick.by ? <span className="text-ash"> by {pick.by}</span> : null}
        </span>
        <span className="shrink-0 text-[13px] text-ash">{pick.status === 'kept' ? 'kept' : `new, ${writtenOn(pick.addedAt)}`}</span>
      </span>
      <span className="break-words text-[13px] text-ash">{pick.why}</span>
      <span className="flex flex-wrap gap-2">
        {pick.status !== 'kept' ? (
          <Button variant="outline" onClick={() => void setStatus(pick.id, 'kept')} data-testid="pick-keep">
            Keep
          </Button>
        ) : null}
        <Button variant="outline" onClick={() => void setStatus(pick.id, 'dismissed')} data-testid="pick-dismiss">
          Dismiss
        </Button>
        {pick.kind === 'book' ? (
          inBooks || added ? (
            <span className="inline-flex h-11 items-center text-[13px] text-ash" data-testid="pick-in-books">
              In your books
            </span>
          ) : (
            <Button
              variant="outline"
              onClick={() => void bookRepo.addWishlist(pick.title, pick.by).then(() => setAdded(true))}
              data-testid="pick-add-book"
              data-title={titleKey}
            >
              Add to my books
            </Button>
          )
        ) : null}
      </span>
    </li>
  );
}

/** The whole read: overall, every area, the picks by kind; then what the mind web holds. */
export function KnowsDetail({ date, profile, onTalk }: { date: string; profile: Profile; onTalk(line: string): void }) {
  const books = useBookTitles();
  const guide = profile.guide;
  const filled = hasGuide(guide);
  const groups = picksByKind(guide);
  const dismissed = guide?.picks.filter((p) => p.status === 'dismissed').length ?? 0;
  return (
    <div className="flex flex-col gap-4">
      <section className="tile flex flex-col gap-2 p-4" aria-label="The overall read" data-testid="read-sheet-overall">
        <TileTitle note={filled ? `written ${writtenOn(guide.at)}` : 'not written yet'}>Where your life stands</TileTitle>
        <p className="m-0 break-words">
          {filled && guide.overall.trim() ? guide.overall : 'Claude has not written its read yet. Ask it to, and it fills this in from everything it knows.'}
        </p>
        <Above>
          <Button onClick={() => onTalk(filled ? UPDATE_READ_LINE : READ_LINE)} data-testid="read-update">
            {filled ? 'Update the read' : 'Ask for my read'}
          </Button>
        </Above>
      </section>

      <section className="tile flex flex-col gap-2 p-4" aria-label="Life areas" data-testid="read-areas">
        <TileTitle note={filled ? `${guide.areas.length} of 11 read` : undefined}>Each area</TileTitle>
        <ul className="m-0 flex list-none flex-col p-0">
          {guideAreas(guide).map(({ area, label, entry }) => (
            <li key={area} className="flex flex-col gap-0.5 border-t border-line py-2.5 first:border-t-0" data-testid={`read-area-${area}`}>
              <span className="text-chalk">{label}</span>
              {entry ? (
                <>
                  {entry.state ? <span className="break-words text-[13px] text-ash">{entry.state}</span> : null}
                  {entry.next ? (
                    <span className="break-words text-[13px]">
                      <span className="text-ash">Next: </span>
                      {entry.next}
                    </span>
                  ) : null}
                </>
              ) : (
                <span className="text-[13px] text-ash">Nothing read yet.</span>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="tile flex flex-col gap-2 p-4" aria-label="Picks" data-testid="read-picks">
        <TileTitle note={dismissed ? `${dismissed} dismissed` : undefined}>Picks</TileTitle>
        {groups.length ? (
          groups.map((g) => (
            <div key={g.kind} className="flex flex-col" data-testid={`picks-${g.kind}`}>
              <h3 className="m-0 pt-2 font-display text-[15px] font-semibold">{g.label}</h3>
              <ul className="m-0 flex list-none flex-col p-0">
                {g.picks.map((p) => (
                  <PickRow key={p.id} pick={p} inBooks={!!books?.has(p.title.trim().toLowerCase().replace(/\s+/g, ' '))} />
                ))}
              </ul>
            </div>
          ))
        ) : (
          <p className="m-0 text-ash">Ask Claude what to read, take, train or study, and its picks are kept here.</p>
        )}
      </section>

      <MindWebDetail date={date} profile={profile} />
    </div>
  );
}

/** Learned today, what matters most, the State of Me, and the people: what the old tile's sheet showed. */
export function MindWebDetail({ date, profile }: { date: string; profile: Profile }) {
  const web = useWebGraph();
  const people = usePeople();
  const [all, setAll] = useState(false);
  if (!web || !people) return null;
  const facts = web.nodes.reduce((n, node) => n + node.facts.length, 0);
  const today = lastFacts(web.nodes, 200).filter((f) => f.date === date);
  const recent = lastFacts(web.nodes, all ? ALL_FACTS : 6);
  const top = rankNodes(web.nodes).slice(0, 7);
  const state = profile.stateOfMeMd?.trim().replace(/^#+\s*state of me\s*\n+/i, '');

  return (
    <div className="flex flex-col gap-4">
      <h2 className="m-0 pt-2 font-display text-[17px] font-semibold">What Claude knows</h2>
      <p className="m-0 text-ash" data-testid="knows-counts">
        {plural(web.nodes.length, 'thread')}, {plural(facts, 'fact')}. Claude reads these before every answer and adds to them when you tell it something
        lasting.
      </p>
      <section className="tile flex flex-col gap-2 p-4" aria-label="Learned lately" data-testid="learned">
        <TileTitle note={today.length ? `${today.length} today` : undefined}>Learned lately</TileTitle>
        {recent.length ? (
          <ul className="m-0 flex list-none flex-col p-0">
            {recent.map((f, i) => (
              <li key={`${f.label}-${i}`} className="flex flex-col gap-0.5 border-t border-line py-2.5 first:border-t-0">
                <span className="flex items-baseline justify-between gap-3 text-[13px] text-ash">
                  <span className="min-w-0 truncate text-chalk">{f.label}</span>
                  <span className="shrink-0">
                    {f.type}, {f.date === date ? 'today' : formatShortDate(f.date)}
                  </span>
                </span>
                <span>{f.text}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-ash">Nothing yet. Tell Claude about a person, a plan or a decision.</p>
        )}
        {facts > 6 ? (
          <button
            type="button"
            onClick={() => setAll((on) => !on)}
            aria-expanded={all}
            className="min-h-11 cursor-pointer self-start border-0 bg-transparent p-0 text-[13px] text-chalk underline underline-offset-4"
            data-testid="all-facts"
          >
            {all ? 'Show the newest 6' : `Show all ${Math.min(facts, ALL_FACTS)}${facts > ALL_FACTS ? ' newest' : ''} facts, with the day each was learned`}
          </button>
        ) : null}
      </section>

      <section className="tile flex flex-col gap-2 p-4" aria-label="Matters most">
        <TileTitle note="read first">Matters most</TileTitle>
        {top.length ? (
          <ul className="m-0 flex list-none flex-col p-0">
            {top.map((n) => {
              const line = n.summaryMd.trim() || n.facts[n.facts.length - 1]?.text || '';
              return (
                <li key={n.id} className="flex flex-col gap-0.5 border-t border-line py-2.5 first:border-t-0">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate">{n.label}</span>
                    <span className="shrink-0 text-[13px] text-ash">{n.type}</span>
                  </span>
                  {line ? <span className="text-[13px] text-ash">{oneLine(line, 160)}</span> : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="m-0 text-ash">The web is empty. It starts with the first thing you tell Claude, or tonight's letter.</p>
        )}
      </section>

      <section className="tile-bone flex flex-col gap-2 p-4" aria-label="State of Me">
        <TileTitle tone="bone" note={profile.stateOfMeAt ? `written ${formatShortDate(profile.stateOfMeAt.slice(0, 10))}` : 'not written yet'}>
          State of Me
        </TileTitle>
        {state ? (
          <p className="letter m-0 text-[16px]">{oneLine(state, 480)}</p>
        ) : (
          <p className="m-0 text-bone-mute">The first weekly review writes it. Until then Claude reads your Origin Sheet and the logs.</p>
        )}
      </section>
      <p className="m-0 text-[13px] text-ash">People: {treeMeta(people, date)}</p>
      <div className="flex flex-wrap gap-3">
        <Link to="/web" className="inline-flex h-11 items-center rounded-full bg-slate-2 px-4 text-chalk no-underline">
          Open the mind web
        </Link>
        <Link to="/vault/origin" className="inline-flex h-11 items-center rounded-full bg-slate-2 px-4 text-chalk no-underline">
          Read the State of Me
        </Link>
      </div>
    </div>
  );
}
