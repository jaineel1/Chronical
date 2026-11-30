/** What a tracker shows in a tile cell or a list row: the figure, the change and its colour, the pace. Pure. */
import { fmtNum, fmtSigned, isGood, paceShort, trendChange, trendText, trendWindow } from '../lib/format';
import type { TrackerSummary } from '../lib/load';
import { chartPoints, monthTotal } from '../lib/series';

export interface CellFacts {
  figure: string;
  unit?: string;
  /** "this month" for a sum tracker, else the last reading's day. */
  figureNote?: string;
  change?: string;
  tone: 'good' | 'bad' | 'plain';
  pace?: string;
  spark: number[];
  /** The facts in one sentence, for screen readers. */
  spoken: string;
}

export function cellFacts(s: TrackerSummary, today: string): CellFacts {
  const t = s.tracker;
  const figure = t.sum ? fmtNum(monthTotal(s.days, today)) : s.last ? fmtNum(s.last.value) : 'none';
  const change = trendChange(s.trend);
  const good = isGood(change, t.better);
  const changeText = change === undefined ? undefined : `${fmtSigned(change)} ${trendWindow(s.trend)}`;
  const pace = paceShort(s.pace, t.unit);
  const spark = chartPoints(s.days, today, t.sum ? 84 : 60, { sum: t.sum }).map((d) => d.value);
  const spoken = [
    `${t.name}: ${t.sum ? `${figure} this month` : s.last ? `last ${figure}${t.unit ? ` ${t.unit}` : ''}` : 'no readings yet'}`,
    s.days.length > 1 || t.sum ? trendText(s.trend, t.unit) : '',
    pace ?? '',
  ]
    .filter(Boolean)
    .join('. ');
  return { figure, unit: t.unit, figureNote: t.sum ? 'this month' : undefined, change: changeText, tone: good === undefined ? 'plain' : good ? 'good' : 'bad', pace, spark, spoken };
}

export const TONE_CLASS = { good: 'text-good', bad: 'text-bad', plain: 'text-ash' } as const;
