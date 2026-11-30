import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { PILLAR_LABEL } from '@/data/types';
import { PILLAR_FILL, PillarDot } from '@/ui/primitives';
import type { AheadView, RunningStage } from '../lib/ahead';
import { Entry, Path, PathRow, type NodeKind, type Stretch } from './Path';
import { TodayHead } from './TodayHead';

interface Row {
  key: string;
  node: NodeKind;
  at: number;
  /** The line coming into this row from above. */
  up: Stretch;
  body: ReactNode;
  className?: string;
  testId?: string;
}

function StageBlock({ r }: { r: RunningStage }) {
  const pct = r.days ? Math.min(100, Math.round((r.day / r.days) * 100)) : undefined;
  return (
    <div className="flex flex-col gap-1.5 pb-6" data-testid="journey-stage">
      <div className="flex items-baseline justify-between gap-3">
        <Link to={`/edit/goals/${r.goalId}`} className="link min-w-0 font-display text-[17px] font-semibold leading-tight no-underline">
          {r.program}
        </Link>
        <span className="flex shrink-0 items-center gap-1.5 text-[13px] text-ash">
          <PillarDot pillar={r.pillar} />
          {PILLAR_LABEL[r.pillar]}
        </span>
      </div>
      <p className="m-0 text-[15px] leading-snug">{r.title}</p>
      {r.focus ? <p className="m-0 max-w-[60ch] text-[13px] leading-snug text-ash">{r.focus}</p> : null}
      {pct !== undefined && r.overdue === undefined ? (
        <div
          role="meter"
          aria-label={`${r.program}, ${r.progress}`}
          aria-valuemin={0}
          aria-valuemax={r.days}
          aria-valuenow={r.day}
          className="bar-track mt-1 h-1 w-full max-w-[320px] overflow-hidden rounded-full"
        >
          <div className={`h-full rounded-full ${PILLAR_FILL[r.pillar]}`} style={{ width: `${pct}%` }} />
        </div>
      ) : null}
      <p className={`m-0 text-[13px] leading-snug ${r.overdue !== undefined ? 'text-bad' : 'text-ash'}`}>{r.progress}</p>
      {r.pace && r.trackerId ? (
        <Link to={`/trackers/${r.trackerId}`} className="link self-start text-[13px]">
          {r.pace}
        </Link>
      ) : null}
    </div>
  );
}

/** The Ahead view: today, the stages running now, the dated checkpoints, then the undated goals. */
export function AheadPath({ view, dayNo }: { view: AheadView; dayNo?: number }) {
  const rows: Row[] = [];
  rows.push({
    key: 'today',
    node: 'today',
    at: 14,
    up: 'none',
    testId: 'journey-today',
    body: (
      <div className="flex flex-col gap-1 pb-6">
        <TodayHead label={view.today.label} dayNo={dayNo} />
        <p className="m-0 text-[13px] leading-snug text-ash" data-testid="journey-owed">
          {view.today.owed}
        </p>
        {view.today.late ? (
          <Link to="/upcoming" className="link self-start text-[13px] leading-snug text-bad" data-testid="journey-late">
            {view.today.late}
          </Link>
        ) : null}
      </div>
    ),
  });
  for (const r of view.running) {
    rows.push({ key: r.key, node: 'none', at: 0, up: r.overdue === undefined && r.end ? r.pillar : 'plain', body: <StageBlock r={r} /> });
  }
  for (const r of view.rows) {
    if (r.kind === 'month') {
      rows.push({
        key: r.key,
        node: 'none',
        at: 0,
        up: r.tint ?? 'plain',
        body: <p className="m-0 pb-3 pt-1 font-display text-[17px] font-semibold leading-tight text-ash">{r.label}</p>,
      });
      continue;
    }
    rows.push({
      key: r.key,
      node: 'ahead',
      at: 9,
      up: r.tint ?? 'plain',
      testId: 'journey-node',
      body: (
        <div className="pb-4">
          <p className="m-0 flex items-baseline justify-between gap-3 text-[13px] leading-[18px] text-ash">
            <span>{r.label}</span>
            <span className="shrink-0">{r.when}</span>
          </p>
          <ul className="m-0 list-none p-0">
            {r.entries.map((e) => (
              <li key={e.key}>
                <Entry main={e.main} quiet={e.quiet} to={e.to} bad={e.bad} testId="journey-entry" />
              </li>
            ))}
          </ul>
        </div>
      ),
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <Path label="The path ahead" testId="journey-ahead">
        {rows.map((row, i) => (
          <PathRow key={row.key} node={row.node} at={row.at} up={row.up} down={rows[i + 1]?.up ?? 'none'} testId={row.testId}>
            {row.body}
          </PathRow>
        ))}
      </Path>
      {view.empty ? (
        <p className="m-0 pl-6 text-ash" data-testid="journey-ahead-empty">
          Nothing ahead yet. Tell Claude about an exam, a target or a goal with a date.
        </p>
      ) : null}
      {view.undated.length ? (
        <section aria-labelledby="journey-undated" className="flex flex-col gap-1 pl-6" data-testid="journey-undated">
          <h2 id="journey-undated" className="m-0 font-display text-[17px] font-semibold leading-tight">
            No date yet
          </h2>
          <p className="m-0 text-[13px] text-ash">Give these a date and they show on the path.</p>
          <ul className="m-0 mt-1 list-none p-0">
            {view.undated.map((g) => (
              <li key={g.goalId}>
                <Link to={`/edit/goals/${g.goalId}`} className="flex min-h-11 items-center gap-2.5 text-chalk no-underline hover:underline hover:decoration-ash hover:underline-offset-4">
                  <span className="min-w-0 flex-1">{g.title}</span>
                  <span className="flex shrink-0 items-center gap-1.5 text-[13px] text-ash">
                    <PillarDot pillar={g.pillar} />
                    {PILLAR_LABEL[g.pillar]}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
