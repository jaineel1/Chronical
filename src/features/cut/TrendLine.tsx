import { addDays, daysBetween } from '@/lib/dates';
import { TREND_DAYS, fmtKg, type Weigh } from './cut';

const W = 320;
const H = 120;
const PAD = 8;

/**
 * The weights of the last 28 days as one plain line, oldest on the left; the target as a dashed line when
 * it falls inside the range shown. No library, no axes: the lowest and highest weights are said in words.
 */
export function TrendLine({ points, today, targetKg }: { points: readonly Weigh[]; today: string; targetKg?: number }) {
  if (points.length < 2) return null;
  const first = addDays(today, -(TREND_DAYS - 1));
  const kgs = points.map((p) => p.kg);
  let lo = Math.min(...kgs);
  let hi = Math.max(...kgs);
  const showTarget = targetKg !== undefined && targetKg >= lo - 1 && targetKg <= hi + 1;
  if (showTarget) {
    lo = Math.min(lo, targetKg);
    hi = Math.max(hi, targetKg);
  }
  if (hi - lo < 0.5) {
    const mid = (hi + lo) / 2;
    lo = mid - 0.25;
    hi = mid + 0.25;
  }
  const x = (date: string) => PAD + (daysBetween(first, date) / (TREND_DAYS - 1)) * (W - 2 * PAD);
  const y = (kg: number) => PAD + ((hi - kg) / (hi - lo)) * (H - 2 * PAD);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)} ${y(p.kg).toFixed(1)}`).join(' ');
  const last = points.at(-1)!;
  const label = `Weight over 28 days: from ${fmtKg(points[0]!.kg)} to ${fmtKg(last.kg)} kg, lowest ${fmtKg(Math.min(...kgs))}, highest ${fmtKg(Math.max(...kgs))}.`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-[120px] w-full text-chalk" preserveAspectRatio="none" role="img" aria-label={label} data-testid="cut-trend">
      {showTarget ? <line x1={PAD} x2={W - PAD} y1={y(targetKg)} y2={y(targetKg)} className="text-ash" stroke="currentColor" strokeWidth={1} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" /> : null}
      <path d={d} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
