import { Link } from 'react-router';
import { useLatestBrief, usePillars, useSubStats } from '@/data/hooks';
import { PILLARS, PILLAR_LABEL, SUBSTATS, type Pillar } from '@/data/types';
import { addDays, formatShortDate } from '@/lib/dates';
import { levelFromPoints } from '@/lib/game/level';
import { POTENTIAL_DAYS, pillarPointsMoved } from '@/lib/game/potential';
import { Delta, PILLAR_BG, RoundBar, Spark, TileTitle, useRingOnChange } from '../bits';
import { usePotential, useRecentDays, type DayPoint } from '../queries';
import { Tile } from './Tile';

function usePillarRows() {
  const pillars = usePillars();
  const brief = useLatestBrief();
  const moved = brief ? pillarPointsMoved([...(brief.routineStats ?? []), ...brief.stats]) : undefined;
  const rows = PILLARS.map((p) => ({
    pillar: p,
    level: levelFromPoints(pillars?.[p]?.points ?? 0),
    delta: moved ? Math.round(moved[p] * 10) / 10 : 0,
  }));
  const max = Math.max(10, Math.ceil(Math.max(...rows.map((r) => r.level)) / 5) * 5);
  return {
    rows,
    max,
    brief,
    ready: pillars !== undefined && brief !== undefined,
  };
}

/** Five bars in the pillar colours, each with its level and the last letter's move. */
export function PillarsTile({ focus, onOpen, className = '' }: { focus: { pillar: Pillar; nonce: number } | null; onOpen(): void; className?: string }) {
  const { rows, max, brief, ready } = usePillarRows();
  const ring = useRingOnChange(focus?.nonce);
  return (
    <Tile label="Open pillars, potential and trends" onOpen={onOpen} className={`${className} ${ring}`} testId="tile-pillars">
      <TileTitle note={brief ? `moved ${formatShortDate(brief.date)}` : 'no letter yet'}>Pillars</TileTitle>
      {ready ? (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {rows.map((r) => (
            <li key={r.pillar} className={`flex flex-col gap-1.5 ${focus?.pillar === r.pillar ? 'rounded-inner' : ''}`} data-testid={`pillar-${r.pillar}`}>
              <span className="flex items-baseline gap-2">
                <i className={`inline-block h-2 w-2 shrink-0 rounded-full ${PILLAR_BG[r.pillar]}`} aria-hidden="true" />
                <span className={`min-w-0 flex-1 truncate ${focus?.pillar === r.pillar ? 'font-semibold' : ''}`}>{PILLAR_LABEL[r.pillar]}</span>
                <span className="shrink-0 tabular-nums">{r.level.toFixed(1)}</span>
                <Delta value={r.delta} className="w-9 shrink-0 text-right text-[13px]" />
              </span>
              <RoundBar value={r.level} max={max} pillar={r.pillar} label={`${PILLAR_LABEL[r.pillar]}, level ${r.level.toFixed(1)}`} />
            </li>
          ))}
        </ul>
      ) : null}
    </Tile>
  );
}

function mean(values: (number | undefined)[]): number | undefined {
  const known = values.filter((v): v is number => v !== undefined);
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : undefined;
}

const TRENDS: readonly {
  label: string;
  value: (d: DayPoint) => number | undefined;
  show: (v: number) => string;
  max?: number;
  zoom?: boolean;
}[] = [
  {
    label: 'Routines',
    value: (d) => d.routines,
    show: (v) => `${Math.round(v * 100)}%`,
    max: 1,
  },
  {
    label: 'Sleep',
    value: (d) => d.log?.sleepHours,
    show: (v) => `${(Math.round(v * 10) / 10).toFixed(1)} h`,
    max: 10,
  },
  {
    label: 'Mood',
    value: (d) => d.log?.mood,
    show: (v) => `${(Math.round(v * 10) / 10).toFixed(1)} of 5`,
    max: 5,
  },
  {
    label: 'Weight',
    value: (d) => d.log?.weightKg,
    show: (v) => `${v.toFixed(1)} kg`,
    zoom: true,
  },
  {
    label: 'Screen',
    value: (d) => d.log?.screenMin,
    show: (v) => `${Math.round(v)} min`,
  },
];

/** Sub-stats, where each pillar is heading in 90 days, and the 14-day trends. */
export function PillarsDetail({ date, focus }: { date: string; focus?: Pillar }) {
  const { rows, max: rowMax } = usePillarRows();
  const subs = useSubStats();
  const pot = usePotential(date);
  const days = useRecentDays(date);
  if (!subs || !pot || !days) return null;
  const max = Math.max(rowMax, Math.ceil(Math.max(...pot.rows.map((r) => r.atCeiling)) / 5) * 5);
  const shares = pot.rows.map((r) => r.share).filter((s): s is number => s !== undefined);
  const overall = shares.length ? Math.round((shares.reduce((a, b) => a + b, 0) / shares.length) * 100) : undefined;
  const pct = (v: number) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;

  return (
    <div className="flex flex-col gap-4">
      {rows.map((r) => (
        <section
          key={r.pillar}
          className={`tile flex flex-col gap-2.5 p-4 ${focus === r.pillar ? 'hs-ring' : ''}`}
          aria-label={PILLAR_LABEL[r.pillar]}
          data-testid={`detail-${r.pillar}`}
        >
          <span className="flex items-baseline gap-2">
            <i className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${PILLAR_BG[r.pillar]}`} aria-hidden="true" />
            <span className="min-w-0 flex-1 font-display text-[17px] font-semibold">{PILLAR_LABEL[r.pillar]}</span>
            <span className="figure text-[22px]">{r.level.toFixed(1)}</span>
            <Delta value={r.delta} className="w-9 text-right text-[13px]" />
          </span>
          {SUBSTATS[r.pillar].map((name) => {
            const s = subs.find((x) => x.pillar === r.pillar && x.name === name);
            const level = levelFromPoints(s?.points ?? 0);
            return (
              <div key={name} className="grid grid-cols-[104px_1fr_36px] items-center gap-3 text-[13px]">
                <span className="truncate text-ash">{name}</span>
                <RoundBar value={level} max={max} pillar={r.pillar} thin />
                <span className="text-right tabular-nums">{level.toFixed(1)}</span>
              </div>
            );
          })}
        </section>
      ))}

      <section className="tile flex flex-col gap-3 p-4" aria-label="Potential" data-testid="potential">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="m-0 font-display text-[17px] font-semibold">In {POTENTIAL_DAYS} days</h3>
          <span className="text-[13px] text-ash">by {formatShortDate(addDays(date, POTENTIAL_DAYS))}</span>
        </div>
        {pot.rows.map((r) => (
          <div key={r.pillar} className="flex flex-col gap-1.5" data-testid={`potential-${r.pillar}`}>
            <span className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="flex items-center gap-2">
                <i className={`inline-block h-2 w-2 rounded-full ${PILLAR_BG[r.pillar]}`} aria-hidden="true" />
                {PILLAR_LABEL[r.pillar]}
              </span>
              <span className="text-ash">
                <span className="text-chalk">{r.level.toFixed(1)}</span> now,{' '}
                <span className={r.atPace < r.level ? 'text-bad' : 'text-chalk'}>{r.atPace.toFixed(1)}</span> at this pace,{' '}
                <span className="text-chalk">{r.atCeiling.toFixed(1)}</span> at best
              </span>
            </span>
            <div
              role="img"
              aria-label={`${PILLAR_LABEL[r.pillar]}: level ${r.level.toFixed(1)} now, ${r.atPace.toFixed(1)} at this pace, ${r.atCeiling.toFixed(1)} with every routine done`}
              className="relative h-1.5 overflow-hidden rounded-full bg-line"
            >
              <div className="hs-grow absolute inset-y-0 left-0 rounded-full bg-ash/45" style={{ width: pct(r.atCeiling) }} />
              <div className="hs-grow absolute inset-y-0 left-0 rounded-full bg-ash" style={{ width: pct(Math.max(r.atPace, r.level)) }} />
              <div className={`absolute inset-y-0 left-0 rounded-full ${PILLAR_BG[r.pillar]}`} style={{ width: pct(r.level) }} />
            </div>
          </div>
        ))}
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ash" data-testid="potential-legend">
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-1.5 w-4 rounded-full bg-chalk" aria-hidden="true" />
            now, in the pillar's colour
          </span>
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-1.5 w-4 rounded-full bg-ash" aria-hidden="true" />
            at this pace
          </span>
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-1.5 w-4 rounded-full bg-ash/45" aria-hidden="true" />
            every routine done
          </span>
        </span>
        <p className="m-0 text-[13px] text-ash">
          {overall !== undefined ? `The last 14 days ran at ${overall}% of your routines. ` : 'Add routines to give the pillars a ceiling. '}
          Arithmetic, not a promise.
        </p>
        {pot.weakest.length ? <p className="m-0 text-[13px]">Lowest: {pot.weakest.join(', ')}</p> : null}
        {pot.strongest.length ? <p className="m-0 text-[13px] text-ash">Highest: {pot.strongest.join(', ')}</p> : null}
      </section>

      <section className="tile flex flex-col gap-1 p-4" aria-label="Trends">
        <div className="flex items-baseline justify-between gap-3 pb-1">
          <h3 className="m-0 font-display text-[17px] font-semibold">Trends</h3>
          <span className="text-[13px] text-ash">14 days, today last</span>
        </div>
        {TRENDS.map((t) => {
          const values = days.map(t.value);
          const avg = mean(values);
          return (
            <div key={t.label} className="flex items-center justify-between gap-3 border-t border-line py-2 first:border-t-0">
              <span className="w-[76px] shrink-0">{t.label}</span>
              <Spark values={values} max={t.max} zoom={t.zoom} label={`${t.label}, last 14 days`} width={120} />
              <span className="min-w-[80px] shrink-0 text-right text-[13px] text-ash">{avg === undefined ? 'nothing yet' : `avg ${t.show(avg)}`}</span>
            </div>
          );
        })}
      </section>

      <div className="flex flex-wrap gap-3">
        <Link to="/you" className="inline-flex h-11 items-center rounded-full bg-slate-2 px-4 text-chalk no-underline">
          Open You
        </Link>
        <Link to="/map" className="inline-flex h-11 items-center rounded-full bg-slate-2 px-4 text-chalk no-underline">
          Open the Map
        </Link>
      </div>
    </div>
  );
}
