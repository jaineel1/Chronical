import { BAR_WEEKS } from '@/data/projectRepo';
import { hoursText } from './lib';

/**
 * Hours per week for the last four weeks as four plain bars, this week last and brightest. `max` is the
 * tallest week across what is shown together, so bars of different projects compare.
 */
export function WeekBars({ weeks, max, name }: { weeks: readonly number[]; max: number; name: string }) {
  const top = Math.max(max, 60);
  const label = `${name}, hours per week, oldest first: ${weeks.map(hoursText).join(', ')}`;
  return (
    <span role="img" aria-label={label} className="flex h-7 shrink-0 items-end gap-1" data-testid="week-bars">
      {weeks.map((m, i) => (
        <span key={i} className="flex h-full w-3 items-end rounded-[3px] bg-line">
          <span
            className={`block w-full rounded-[3px] ${i === BAR_WEEKS - 1 ? 'bg-chalk' : 'bg-ash'}`}
            style={{ height: `${m > 0 ? Math.max(8, Math.round((m / top) * 100)) : 0}%` }}
          />
        </span>
      ))}
    </span>
  );
}
