import { dayName, moodWord, one } from './lib';

const MAX_PX = 56;

/**
 * The last days as one small bar per day: the day's average mood, 1 to 5. A day without a check-in
 * is a short line-coloured stub. Ash bars, no new colours, nothing that reads as good or bad.
 */
export function MoodBars({ days }: { days: { date: string; mood: number | null }[] }) {
  const said = days.filter((d) => d.mood !== null).length;
  return (
    <div role="img" aria-label={`Mood on each of the last ${days.length} days; ${said} with a check-in.`} data-testid="mood-bars">
      <div className="flex items-end gap-[3px]" style={{ height: MAX_PX }}>
        {days.map((d) => (
          <span
            key={d.date}
            title={d.mood === null ? `${dayName(d.date)}: no check-in` : `${dayName(d.date)}: ${one(d.mood)}, ${moodWord(d.mood)}`}
            className={`min-w-0 flex-1 rounded-full ${d.mood === null ? 'bg-line' : 'bg-ash'}`}
            style={{ height: d.mood === null ? 3 : Math.max(6, Math.round((d.mood / 5) * MAX_PX)) }}
            data-testid={d.mood === null ? 'bar-empty' : 'bar-day'}
          />
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[12px] text-ash">
        <span>{days[0] ? dayName(days[0].date) : ''}</span>
        <span>Today</span>
      </div>
    </div>
  );
}
