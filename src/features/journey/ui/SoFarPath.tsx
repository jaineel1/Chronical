import type { ReactNode } from 'react';
import { Button } from '@/ui/primitives';
import type { SoFarView } from '../lib/soFar';
import { Entry, Path, PathRow, type NodeKind } from './Path';
import { TodayHead } from './TodayHead';

interface Row {
  key: string;
  node: NodeKind;
  at: number;
  body: ReactNode;
  testId?: string;
}

/** The So far view: today, then chapters and weeks running back to Day 1. */
export function SoFarPath({ view, todayLabel, dayNo, onMore }: { view: SoFarView; todayLabel: string; dayNo?: number; onMore(): void }) {
  const rows: Row[] = [
    { key: 'today', node: 'today', at: 14, testId: 'journey-today', body: <div className="pb-5"><TodayHead label={todayLabel} dayNo={dayNo} /></div> },
  ];
  for (const c of view.chapters) {
    rows.push({
      key: c.key,
      node: 'none',
      at: 0,
      testId: 'journey-chapter',
      body: (
        <h2 className="m-0 flex flex-wrap items-baseline gap-x-2.5 pb-4 pt-1">
          <span className="font-display text-[17px] font-semibold leading-tight">{c.title}</span>
          <span className="text-[13px] font-normal text-ash">{c.range}</span>
        </h2>
      ),
    });
    for (const w of c.weeks) {
      rows.push({
        key: w.key,
        node: 'none',
        at: 0,
        testId: 'journey-week',
        body: w.quiet ? (
          <p className="m-0 flex flex-wrap items-baseline gap-x-2.5 pb-4 text-[13px] text-ash">
            <span>{w.label}</span>
            <span>{w.summary}</span>
          </p>
        ) : (
          <div className="pb-3">
            <h3 className="m-0 text-[15px] font-semibold leading-snug">{w.label}</h3>
            <p className="m-0 mt-0.5 text-[13px] leading-snug text-ash">{w.summary}</p>
          </div>
        ),
      });
      for (const e of w.events) {
        rows.push({
          key: `${w.key}-${e.key}`,
          node: 'behind',
          at: e.lesson ? 16 : 15,
          testId: e.lesson ? 'journey-lesson' : 'journey-event',
          body: (
            <div className="pb-2">
              <Entry main={e.main} quiet={e.quiet} to={e.to} lesson={e.lesson} />
            </div>
          ),
        });
      }
      // A little air before the next week.
      const last = rows[rows.length - 1];
      if (last && last.node === 'behind') last.body = <div className="pb-3">{last.body}</div>;
    }
  }
  if (view.more) {
    rows.push({
      key: 'more',
      node: 'none',
      at: 0,
      body: (
        <div className="pb-2 pt-1">
          <Button variant="outline" onClick={onMore} data-testid="journey-more">
            Show earlier
          </Button>
        </div>
      ),
    });
  }
  if (view.begin) {
    rows.push({ key: 'begin', node: 'behind', at: 15, testId: 'journey-begin', body: <Entry main={view.begin} /> });
  }

  return (
    <Path label="The path so far" testId="journey-sofar">
      {rows.map((row, i) => (
        <PathRow key={row.key} node={row.node} at={row.at} up={i === 0 ? 'none' : 'plain'} down={i < rows.length - 1 ? 'plain' : 'none'} testId={row.testId}>
          {row.body}
        </PathRow>
      ))}
    </Path>
  );
}
