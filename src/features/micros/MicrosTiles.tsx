import { useEffect, useState } from 'react';
import { supplementRepo } from '@/data/supplementRepo';
import type { Supplement } from '@/data/types';
import { setSupplement } from '@/features/coach/read';
import { RoundBar, TileTitle, plural } from '@/features/console/bits';
import { useVoiceSession } from '@/features/console/sessionContext';
import { MICROS, microFigure, microList, microRows, type MicroRow } from '@/lib/intake/micros';
import { Button } from '@/ui/primitives';
import { useMicroDay, useMissingCount } from './queries';
import { SLOT_WORDS, type MicroDay } from './read';

/** The line "Fill in older meals" sends: his press, so his call to spend. */
export const FILL_LINE = 'Fill in the calories and the vitamins and minerals of my older meals.';

function refText(r: MicroRow): string {
  if (r.target === undefined) return 'No daily value is set for it.';
  const what = r.ownTarget ? 'your target' : r.spec.ceiling ? 'the daily ceiling' : 'the daily value';
  return `${r.pct}% of ${what} (${microFigure(r.target)} ${r.spec.unit}).`;
}

function Row({ r }: { r: MicroRow }) {
  const past = r.spec.ceiling && !r.ownTarget && r.target !== undefined && r.total > r.target;
  return (
    <li className="flex flex-col gap-1.5" data-testid={`micro-${r.spec.id}`} data-over={r.over ? 'yes' : undefined}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 text-[15px]">{r.spec.label}</span>
        <span className="shrink-0 text-right">
          <span className="figure text-[17px]" data-testid={`micro-total-${r.spec.id}`}>
            {microFigure(r.total)}
          </span>
          <span className="text-[13px] text-ash">{` ${r.spec.unit}`}</span>
        </span>
      </div>
      {r.target !== undefined ? <RoundBar value={r.total} max={r.target} thin label={`${r.spec.label} of ${r.ownTarget ? 'your target' : 'the daily value'}`} /> : null}
      <span className="text-[13px] text-ash">
        {refText(r)}
        {r.supp > 0 ? ` Food ${microFigure(r.food)}, supplements ${microFigure(r.supp)}.` : ''}
      </span>
      {past ? <span className="text-[13px] text-bad">Over the daily ceiling.</span> : null}
      {r.over ? (
        <span className="text-[13px] text-bad" data-testid={`micro-over-${r.spec.id}`}>
          {`Above the upper limit of ${microFigure(r.spec.ul!)} ${r.spec.unit} a day${r.spec.ulOn === 'supp' ? ' from supplements' : ''}. Worth showing a doctor or pharmacist what you take.`}
        </span>
      ) : null}
    </li>
  );
}

function Micronutrients({ day }: { day: MicroDay }) {
  const [all, setAll] = useState(false);
  const rows = microRows(day.food, day.supp, day.own, all);
  const any = rows.some((r) => r.total > 0);
  const without = day.portions - day.withMicros;
  const older = useMissingCount();
  const session = useVoiceSession();
  return (
    <section className="tile flex flex-col gap-3 p-4 lg:p-5" aria-label="Micronutrients" data-testid="food-micros">
      <TileTitle note={any ? 'estimates' : undefined}>Micronutrients</TileTitle>
      {any || all ? (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {rows.map((r) => (
            <Row key={r.spec.id} r={r} />
          ))}
        </ul>
      ) : (
        <p className="m-0 text-[13px] text-ash" data-testid="micros-empty">
          {day.portions ? 'The portions of this day carry no vitamin or mineral amounts. Ask Claude to add them.' : 'Tell Claude what you ate and the vitamins and minerals come with it.'}
        </p>
      )}
      {any && without > 0 ? (
        <p className="m-0 text-[13px] text-ash" data-testid="micros-missing">
          {`${without} of ${plural(day.portions, 'portion')} carry no amounts, so the food side runs low.`}
        </p>
      ) : null}
      {older && older.portions > 0 ? (
        <div className="flex flex-col items-start gap-2 border-t border-line pt-3" data-testid="micros-older">
          <p className="m-0 text-[13px] text-ash">{`${plural(older.portions, 'portion')} of ${plural(older.foods, 'saved meal')} logged so far ${older.portions === 1 ? 'lacks' : 'lack'} numbers.`}</p>
          {session?.online ? (
            <Button variant="outline" onClick={() => session.ask(FILL_LINE)} data-testid="micros-fill">
              Fill in older meals
            </Button>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span className="text-[13px] text-ash">Against the daily values printed on labels, one set for all adults.</span>
        <Button variant="text" onClick={() => setAll((v) => !v)} data-testid="micros-all" aria-expanded={all}>
          {all ? 'Only what was logged' : `All ${MICROS.length}`}
        </Button>
      </div>
    </section>
  );
}

function Supplements({ day }: { day: MicroDay }) {
  const [removed, setRemoved] = useState<Supplement | null>(null);
  useEffect(() => {
    if (!removed) return;
    const t = setTimeout(() => setRemoved(null), 15_000);
    return () => clearTimeout(t);
  }, [removed]);
  const slots = (['am', 'pm'] as const).filter((slot) => day.stack.some((i) => i.supplement.slot === slot || i.supplement.slot === 'both'));
  return (
    <section className="tile flex flex-col gap-3 p-4 lg:p-5" aria-label="Supplements" data-testid="food-supplements">
      <TileTitle note={day.stack.length ? `${day.stack.length} on file` : undefined}>Supplements</TileTitle>
      {day.stack.length ? (
        <>
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            {slots.map((slot) => (
              <label key={slot} className="flex min-h-11 cursor-pointer items-center gap-3">
                <input type="checkbox" className="check" checked={day.taken[slot]} onChange={(e) => void setSupplement(day.date, slot, e.target.checked)} data-testid={`supp-tick-${slot}`} />
                <span>{slot === 'am' ? 'Morning taken' : 'Night taken'}</span>
              </label>
            ))}
          </div>
          <ul className="m-0 flex list-none flex-col p-0">
            {day.stack.map(({ supplement: s, times }) => (
              <li key={s.id} className="flex items-start gap-3 border-t border-line py-2.5 first:border-t-0" data-testid="supp-row" data-counted={times}>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span>{s.name}</span>
                  <span className="text-[13px] text-ash">{`${s.dose ? `${s.dose}, ` : ''}${SLOT_WORDS[s.slot]}${times ? '' : ', not counted yet'}`}</span>
                  <span className="text-[13px] text-ash">{microList(s.micros) || 'No amounts on file. Send Claude a photo of the label.'}</span>
                </span>
                <Button
                  variant="text"
                  onClick={() => {
                    void supplementRepo.archive(s.id);
                    setRemoved(s);
                  }}
                  aria-label={`Remove ${s.name}`}
                  data-testid="supp-remove"
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="m-0 text-[13px] text-ash" data-testid="supp-empty">
          Tell Claude what you take, or send it a photo of the label. Each one then counts on the days you tick your supplements.
        </p>
      )}
      {removed ? (
        <div role="status" className="flex items-center justify-between gap-3" data-testid="supp-removed">
          <span className="min-w-0 truncate text-[13px] text-ash">Removed {removed.name}.</span>
          <Button
            variant="outline"
            onClick={() => {
              void supplementRepo.restore(removed.id);
              setRemoved(null);
            }}
            data-testid="supp-undo"
          >
            Undo
          </Button>
        </div>
      ) : null}
    </section>
  );
}

/** The day's vitamins and minerals from food and supplements, and the supplements themselves. */
export function MicrosTiles({ date }: { date: string }) {
  const day = useMicroDay(date);
  if (!day) return null;
  return (
    <>
      <Micronutrients day={day} />
      <Supplements day={day} />
    </>
  );
}
