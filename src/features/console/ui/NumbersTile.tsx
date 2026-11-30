import { Link } from 'react-router';
import { useDayLog } from '@/data/hooks';
import type { DayLog } from '@/data/types';
import { formatShortDate } from '@/lib/dates';
import { formatScreen } from '@/lib/prompt/dayLog';
import { Count, Spark, TileTitle, useRingOnChange } from '../bits';
import { useRecentDays } from '../queries';
import { Tile } from './Tile';

export interface NumberDef {
  key: string;
  label: string;
  value: (log: DayLog | null | undefined) => number | undefined;
  show: (v: number) => string;
  unit: string;
  /** What to say to Claude when it is missing. */
  invite: string;
  max?: number;
  zoom?: boolean;
}

export const NUMBERS: readonly NumberDef[] = [
  {
    key: 'sleep',
    label: 'Sleep',
    value: (l) => l?.sleepHours,
    show: (v) => (Math.round(v * 10) / 10).toFixed(1),
    unit: 'h',
    invite: 'Tell Claude how you slept',
    max: 10,
  },
  {
    key: 'weight',
    label: 'Weight',
    value: (l) => l?.weightKg,
    show: (v) => v.toFixed(1),
    unit: 'kg',
    invite: 'Say your weight',
    zoom: true,
  },
  {
    key: 'mood',
    label: 'Mood',
    value: (l) => l?.mood,
    show: (v) => String(Math.round(v)),
    unit: 'of 5',
    invite: 'Say how you feel, 1 to 5',
    max: 5,
  },
  {
    key: 'steps',
    label: 'Steps',
    value: (l) => l?.steps,
    show: (v) => Math.round(v).toLocaleString('en-IN'),
    unit: '',
    invite: 'Say your steps',
  },
  {
    key: 'screen',
    label: 'Screen',
    value: (l) => l?.screenMin,
    show: (v) => formatScreen(Math.round(v)),
    unit: 'h:mm',
    invite: 'Say your screen time',
  },
  {
    key: 'water',
    label: 'Water',
    value: (l) => l?.waterL,
    show: (v) => (Math.round(v * 10) / 10).toFixed(1),
    unit: 'L',
    invite: 'Say how much water',
  },
];

function Figure({ def, log, days }: { def: NumberDef; log: DayLog | null | undefined; days: ReturnType<typeof useRecentDays> }) {
  const v = def.value(log);
  const series = (days ?? []).map((d) => def.value(d.log));
  const last = [...series].reverse().find((x) => x !== undefined);
  const ring = useRingOnChange(v);
  return (
    <div className={`flex min-w-0 flex-col gap-1 rounded-inner ${ring}`} data-testid={`number-${def.key}`}>
      <span className="text-[13px] text-bone-mute">{def.label}</span>
      {v !== undefined ? (
        <span className="flex items-baseline gap-1 whitespace-nowrap">
          <span className="figure text-[34px]">
            <Count value={v} format={def.show} />
          </span>
          {def.unit ? <span className="text-[13px] text-bone-mute">{def.unit}</span> : null}
        </span>
      ) : (
        <span className="flex min-h-[34px] flex-col justify-end text-[13px] leading-snug text-bone-ink">
          {last !== undefined ? (
            <span className="text-bone-mute">
              Last {def.show(last)} {def.unit}
            </span>
          ) : null}
          <span>{def.invite}</span>
        </span>
      )}
      <Spark values={series} max={def.max} zoom={def.zoom} label={`${def.label}, last 14 days`} tone="bone" width={128} height={26} />
    </div>
  );
}

/** Six numbers of today, each with its 14 days. Bone: read at a glance. */
export function NumbersTile({ date, onOpen, className = '' }: { date: string; onOpen(): void; className?: string }) {
  const log = useDayLog(date);
  const days = useRecentDays(date);
  const logged = NUMBERS.filter((n) => n.value(log) !== undefined).length;
  return (
    <Tile tone="bone" label="Open the numbers" onOpen={onOpen} className={className} testId="tile-numbers">
      <TileTitle tone="bone" note={`${logged} of ${NUMBERS.length} in today`}>
        Numbers
      </TileTitle>
      <div className="grid grid-cols-2 gap-x-4 gap-y-4" data-testid="number-tiles">
        {NUMBERS.map((n) => (
          <Figure key={n.key} def={n} log={log} days={days} />
        ))}
      </div>
    </Tile>
  );
}

/** The last 14 days of each number, as a table: the line's values in words. */
export function NumbersDetail({ date }: { date: string }) {
  const days = useRecentDays(date);
  if (!days) return null;
  const rows = [...days].reverse();
  return (
    <div className="flex flex-col gap-4">
      <div className="tile-bone overflow-x-auto p-4">
        <table className="w-full border-collapse text-left text-[13px]">
          <caption className="pb-2 text-left font-display text-[17px] font-semibold text-bone-ink">Last 14 days</caption>
          <thead>
            <tr className="text-bone-mute">
              <th scope="col" className="py-1.5 pr-3 font-normal">
                Day
              </th>
              {NUMBERS.map((n) => (
                <th key={n.key} scope="col" className="py-1.5 pr-3 text-right font-normal whitespace-nowrap">
                  {n.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d.date} className="border-t border-bone-ink/12">
                <th scope="row" className="py-1.5 pr-3 font-normal whitespace-nowrap">
                  {d.date === date ? 'Today' : formatShortDate(d.date)}
                </th>
                {NUMBERS.map((n) => {
                  const v = n.value(d.log);
                  return (
                    <td key={n.key} className={`py-1.5 pr-3 text-right tabular-nums whitespace-nowrap ${v === undefined ? 'text-bone-mute' : ''}`}>
                      {v === undefined ? '--' : n.show(v)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="m-0 text-ash">Say any of these to Claude and it lands in today's log: "slept 7 hours, 71.2 kilos, mood 4".</p>
      <Link to="/campfire" className="inline-flex h-11 items-center self-start rounded-full bg-slate-2 px-4 text-chalk no-underline">
        Open the Campfire
      </Link>
    </div>
  );
}
