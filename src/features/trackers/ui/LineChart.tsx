import { fmtNum } from '../lib/format';
import { formatShortDate, daysBetween } from '@/lib/dates';
import type { Day } from '../lib/series';

const W = 600;
const H = 200;
const PAD = 10;

/**
 * A tracker's line over a range, with the target as a dashed line. The svg scales evenly with its
 * box; labels are text around it, so they never stretch. Decoration: the facts are written beside it.
 */
export function LineChart({ points, from, to, target, unit }: { points: readonly Day[]; from: string; to: string; target?: number; unit?: string }) {
  if (!points.length) {
    return <p className="m-0 py-6 text-center text-[13px] text-ash">No readings in this range.</p>;
  }
  const values = points.map((p) => p.value);
  const all = target === undefined ? values : [...values, target];
  const hi = Math.max(...all);
  const lo = Math.min(...all);
  const span = hi - lo || Math.abs(hi) || 1;
  const top = hi + span * 0.08;
  const bottom = lo - span * 0.08;
  const total = Math.max(1, daysBetween(from, to));
  const x = (date: string) => PAD + (Math.min(total, Math.max(0, daysBetween(from, date))) / total) * (W - PAD * 2);
  const y = (v: number) => PAD + ((top - v) / (top - bottom)) * (H - PAD * 2);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.value).toFixed(1)}`).join('');
  return (
    <div className="flex flex-col gap-1" data-testid="tracker-chart">
      <div className="flex justify-between text-[12px] text-ash" aria-hidden="true">
        <span>
          high {fmtNum(Math.max(...values))}, low {fmtNum(Math.min(...values))}
          {unit ? ` ${unit}` : ''}
        </span>
        {target !== undefined ? <span>target {fmtNum(target)}, dashed</span> : null}
      </div>
      <svg aria-hidden="true" viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full text-chalk">
        <line x1={PAD} x2={W - PAD} y1={H - PAD} y2={H - PAD} stroke="var(--color-line)" strokeWidth="1.5" />
        {target !== undefined ? <line x1={PAD} x2={W - PAD} y1={y(target)} y2={y(target)} stroke="var(--color-ash)" strokeWidth="2" strokeDasharray="6 6" /> : null}
        {points.length > 1 ? <path d={d} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /> : null}
        {points.length <= 40 ? points.map((p) => <circle key={p.date} cx={x(p.date)} cy={y(p.value)} r="4" fill="currentColor" />) : null}
      </svg>
      <div className="flex justify-between text-[12px] text-ash" aria-hidden="true">
        <span>{formatShortDate(from)}</span>
        <span>{formatShortDate(to)}</span>
      </div>
    </div>
  );
}
