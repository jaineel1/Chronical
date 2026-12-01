import { useState } from 'react';
import { Link } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { ANGLE_LABEL, PhotoImage } from '@/features/progress/PhotoImage';
import { useToday } from '@/features/study/queries';
import { dayName, untilLabel } from '@/features/trackers/lib/format';
import { Button, Tile } from '@/ui/primitives';
import { cutSummary, fmtKg, paceWords, signedKg, TIGHT_LINE, type CutSummary, type CutTarget } from './cut';
import { useCut } from './queries';
import { TrendLine } from './TrendLine';
import { setTarget, targetProblem } from './write';

const FIELD = 'h-11 w-full min-w-0 rounded-full border-0 bg-slate-2 px-4 text-[16px] text-chalk placeholder:text-ash';

function Row({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3 border-t border-line first:border-t-0" data-testid={testId}>
      <span className="text-ash">{label}</span>
      <span className="text-right">{value}</span>
    </div>
  );
}

function TargetForm({ target, today, onDone }: { target?: CutTarget; today: string; onDone: () => void }) {
  const [kg, setKg] = useState(target?.targetKg !== undefined ? String(target.targetKg) : '');
  const [by, setBy] = useState(target?.byDate ?? '');
  const [start, setStart] = useState(target?.startKg !== undefined ? String(target.startKg) : '');
  const [error, setError] = useState('');
  const num = (s: string) => (s.trim() ? Number(s.replace(',', '.')) : undefined);

  async function save() {
    const change: CutTarget = { targetKg: num(kg), byDate: by || undefined, startKg: num(start) };
    if (change.targetKg === undefined) {
      setError('Give the target in kg.');
      return;
    }
    const problem = targetProblem(change, today);
    if (problem) {
      setError(problem);
      return;
    }
    await setTarget(change, today);
    onDone();
  }

  return (
    <form
      className="flex flex-col gap-3 pt-1"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      onKeyDown={(e) => e.key === 'Escape' && onDone()}
      data-testid="cut-form"
    >
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] text-ash">Target, kg</span>
        <input autoFocus inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value)} className={FIELD} data-testid="cut-target-kg" />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] text-ash">By</span>
        <input type="date" value={by} min={today} onChange={(e) => setBy(e.target.value)} className={FIELD} data-testid="cut-target-by" />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] text-ash">Started at, kg (blank: your latest weigh-in)</span>
        <input inputMode="decimal" value={start} onChange={(e) => setStart(e.target.value)} className={FIELD} data-testid="cut-start-kg" />
      </label>
      {error ? (
        <p className="m-0 text-[13px] text-bad" role="status">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" type="submit" data-testid="cut-save">
          Save target
        </Button>
        <Button variant="text" type="button" className="min-h-11" onClick={onDone}>
          Cancel
        </Button>
        {target ? (
          <Button
            variant="text"
            type="button"
            className="min-h-11"
            onClick={() => {
              void setTarget('clear', today).then(onDone);
            }}
          >
            Remove target
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function TargetTile({ s, target, today }: { s: CutSummary; target?: CutTarget; today: string }) {
  const [editing, setEditing] = useState(false);
  const has = target?.targetKg !== undefined;
  return (
    <Tile
      title="Target"
      note={has && target?.byDate ? `${dayName(target.byDate)}, ${untilLabel(target.byDate, today)}` : undefined}
      action={
        has && !editing ? (
          <Button variant="text" type="button" className="min-h-11" onClick={() => setEditing(true)} data-testid="cut-edit">
            Change
          </Button>
        ) : undefined
      }
      data-testid="cut-target"
    >
      {editing ? (
        <TargetForm target={target} today={today} onDone={() => setEditing(false)} />
      ) : has ? (
        <>
          <p className="figure m-0 text-[34px] leading-none" data-testid="cut-target-figure">
            {fmtKg(target.targetKg!)} kg
          </p>
          <div className="flex flex-col">
            {s.toGo !== undefined ? <Row label="To go" value={`${signedKg(s.toGo)} kg`} /> : null}
            {s.daysLeft !== undefined ? <Row label="Days left" value={s.daysLeft > 0 ? String(s.daysLeft) : 'the date has passed'} testId="cut-days-left" /> : null}
            {s.paceNeeded !== undefined ? <Row label="Pace needed" value={paceWords(s.paceNeeded)} testId="cut-pace-needed" /> : null}
            {s.paceSoFar !== undefined ? <Row label="Pace, last 4 weeks" value={paceWords(s.paceSoFar)} testId="cut-pace-so-far" /> : null}
            {s.paceSinceStart !== undefined && target?.startKg !== undefined ? <Row label={`Since ${fmtKg(target.startKg)} kg${target.startDate ? ` on ${dayName(target.startDate)}` : ''}`} value={paceWords(s.paceSinceStart)} /> : null}
          </div>
          {s.tight ? (
            <p className="m-0 text-[13px] text-ash" data-testid="cut-tight">
              {TIGHT_LINE}
            </p>
          ) : null}
          {!target?.byDate ? <p className="m-0 text-[13px] text-ash">Add a date to see the pace needed.</p> : null}
        </>
      ) : (
        <div className="flex flex-col items-start gap-3">
          <p className="m-0 max-w-[60ch] text-ash" data-testid="cut-no-target">
            Set a target and a date to see the pace needed, or tell Claude, for example "cutting to 70 kg by 1 March".
          </p>
          <Button variant="outline" type="button" onClick={() => setEditing(true)} data-testid="cut-set">
            Set a target
          </Button>
        </div>
      )}
    </Tile>
  );
}

/** `/cut`: weekly averages, the 28-day line, the target and its pace, the two newest photos. No model call. */
export function CutScreen() {
  const today = useToday();
  const data = useCut(today);
  const s = data ? cutSummary(data.weights, data.target, today) : undefined;
  useShellBar('Cut', s?.thisWeek !== undefined ? `${fmtKg(s.thisWeek)} kg this week` : '');
  if (!data || !s) return <Page>{null}</Page>;

  return (
    <Page>
      <div className="flex flex-col gap-3" data-testid="cut-page">
        <Tile tone="bone" title="This week" note="average of the last 7 days" data-testid="cut-week">
          {s.thisWeek !== undefined ? (
            <>
              <p className="figure m-0 text-[56px] leading-none" data-testid="cut-week-avg">
                {fmtKg(s.thisWeek)} <span className="text-[22px]">kg</span>
              </p>
              <p className="m-0 text-bone-mute">
                {s.thisWeekN} {s.thisWeekN === 1 ? 'weigh-in' : 'weigh-ins'}
                {s.lastWeek !== undefined ? `. The 7 days before: ${fmtKg(s.lastWeek)} kg, change ${signedKg(s.change!)} kg.` : '. Nothing from the 7 days before to compare.'}
              </p>
            </>
          ) : (
            <p className="m-0 text-bone-mute" data-testid="cut-no-weight">
              Step on the scale and add today's weight on the Daily check, or tell Claude.
            </p>
          )}
        </Tile>

        {s.trend.length >= 2 ? (
          <Tile title="28 days" note={`${s.trend.length} weigh-ins`} data-testid="cut-trend-tile">
            <TrendLine points={s.trend} today={today} targetKg={data.target?.targetKg} />
            <p className="m-0 flex justify-between text-[13px] text-ash">
              <span>
                {dayName(s.trend[0]!.date)}, {fmtKg(s.trend[0]!.kg)} kg
              </span>
              <span>
                {dayName(s.trend.at(-1)!.date)}, {fmtKg(s.trend.at(-1)!.kg)} kg
              </span>
            </p>
          </Tile>
        ) : null}

        <TargetTile s={s} target={data.target} today={today} />

        <Tile
          title="Photos"
          action={
            <Link to="/progress" className="link inline-flex min-h-11 items-center text-[13px]" data-testid="cut-photos-all">
              All photos
            </Link>
          }
          data-testid="cut-photos"
        >
          {data.photos.length ? (
            <div className="grid grid-cols-2 gap-3">
              {data.photos.map((p) => (
                <figure key={p.id} className="m-0 flex flex-col gap-1.5">
                  <PhotoImage photo={p} />
                  <figcaption className="text-[13px] text-ash">
                    {dayName(p.date)}, {ANGLE_LABEL[p.angle].toLowerCase()}
                    {p.weightKg !== undefined ? `, ${fmtKg(p.weightKg)} kg` : ''}
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : (
            <p className="m-0 text-ash" data-testid="cut-no-photos">
              Take a progress photo on the <Link to="/progress" className="link">Progress</Link> screen; the two newest show here side by side.
            </p>
          )}
        </Tile>
      </div>
    </Page>
  );
}
