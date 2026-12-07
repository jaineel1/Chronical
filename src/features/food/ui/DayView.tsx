import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Page } from '@/app/Shell';
import { mealRepo } from '@/data/repo';
import type { Meal } from '@/data/types';
import { RoundBar, TileTitle, plural } from '@/features/console/bits';
import { useVoiceSession } from '@/features/console/sessionContext';
import { portionName } from '@/lib/nutrition';
import { Button } from '@/ui/primitives';
import { SLOTS, dayLabel, dayName, dayTotals, figureOf, fitting, leftText, measures, missingText, oneDecimal, portionFigures, targetOf, weekAverages, weekRows, whole, type Targets } from '../lib/day';
import { restoreMeal } from '../mealWrites';
import { useFoods, usePortions, useTargets, useToday, useWeekMeals, type Portion } from '../queries';
import { MicrosTiles } from '@/features/micros/MicrosTiles';
import { PortionSheet } from './PortionSheet';

export const ASK_NEXT = 'What should I eat next today, given what is left?';

function Targets4({ date, portions, targets }: { date: string; portions: Portion[]; targets: Targets | undefined }) {
  const totals = dayTotals(portions.map((p) => p.meal));
  const rows = measures(totals.total, targets);
  const none = rows.every((r) => r.target === undefined);
  const missing = missingText(totals);
  return (
    <section className="tile flex flex-col gap-3 p-4 lg:p-5" aria-label="The day against your targets" data-testid="food-totals" data-date={date}>
      <TileTitle note={portions.length ? plural(portions.length, 'portion') : undefined}>Against your targets</TileTitle>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {rows.map((m) => (
          <li key={m.key} className="flex flex-col gap-1.5" data-testid={`total-${m.key}`}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[15px]">{m.label}</span>
              <span className="text-right">
                <span className="figure text-[22px]" data-testid={`eaten-${m.key}`}>
                  {figureOf(m.key, m.eaten)}
                </span>
                {m.target !== undefined ? <span className="text-[13px] text-ash">{` of ${whole(m.target)} ${m.unit}`}</span> : <span className="text-[13px] text-ash">{` ${m.unit}`}</span>}
              </span>
            </div>
            {m.target !== undefined ? (
              <>
                <RoundBar value={m.eaten} max={m.target} thin label={`${m.label} eaten of target`} />
                <span className={`text-[13px] ${m.left! < 0 && m.key !== 'proteinG' ? 'text-bad' : m.left! < 0 ? 'text-good' : 'text-ash'}`} data-testid={`left-${m.key}`}>
                  {leftText(m)}
                </span>
              </>
            ) : null}
          </li>
        ))}
      </ul>
      {none ? (
        <p className="m-0 text-[13px] text-ash" data-testid="food-no-targets">
          Tell Claude your targets.
        </p>
      ) : null}
      {missing ? (
        <p className="m-0 text-[13px] text-ash" data-testid="food-missing">
          {missing}
        </p>
      ) : null}
    </section>
  );
}

function SourceNote({ meal }: { meal: Meal }) {
  if (meal.nutrition?.kcal === undefined) return <>no calories yet</>;
  return <>{meal.nutritionFrom === 'you' ? 'your numbers' : meal.nutritionFrom === 'claude' ? "Claude's estimate" : ''}</>;
}

function Slots({ portions, isToday, onOpen }: { portions: Portion[]; isToday: boolean; onOpen(p: Portion): void }) {
  if (!portions.length) {
    return (
      <p className="m-0 text-ash" data-testid="food-empty">
        {isToday ? 'Nothing logged yet. Tell Claude what you ate and it shows here with its macros.' : 'Nothing logged for this day.'}
      </p>
    );
  }
  return (
    <section className="tile flex flex-col gap-1 p-4 lg:p-5" aria-label="What was eaten" data-testid="food-portions">
      {SLOTS.map(({ slot, label }) => {
        const rows = portions.filter((p) => p.meal.slot === slot);
        if (!rows.length) return null;
        return (
          <div key={slot} className="flex flex-col" data-testid={`slot-${slot}`}>
            <h3 className="m-0 pt-3 pb-1 font-display text-[15px] font-semibold first:pt-0">{label}</h3>
            <ul className="m-0 flex list-none flex-col p-0">
              {rows.map((p) => (
                <li key={p.meal.id} className="border-t border-line first:border-t-0">
                  <button type="button" onClick={() => onOpen(p)} className="flex min-h-14 w-full cursor-pointer flex-col items-start gap-0.5 border-0 bg-transparent px-0 py-2.5 text-left text-chalk" data-testid="portion-row" aria-label={`Edit ${portionName(p.name, p.meal.count)}`}>
                    <span className="text-[15px]">{portionName(p.name, p.meal.count)}</span>
                    <span className="text-[13px] tabular-nums text-ash">
                      {portionFigures(p.meal.nutrition)}
                      {p.meal.nutrition ? ' · ' : ''}
                      <SourceNote meal={p.meal} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

function WhatFits({ portions, targets }: { portions: Portion[]; targets: Targets }) {
  const foods = useFoods();
  const session = useVoiceSession();
  const total = dayTotals(portions.map((p) => p.meal)).total;
  const kcalTarget = targetOf(targets, 'kcal');
  if (!foods?.length || kcalTarget === undefined) return null;
  const kcalLeft = kcalTarget - (total.kcal ?? 0);
  const proteinTarget = targetOf(targets, 'proteinG');
  const proteinLeft = proteinTarget === undefined ? undefined : Math.max(0, proteinTarget - (total.proteinG ?? 0));
  const picks = fitting(foods, kcalLeft);
  return (
    <section className="tile flex flex-col gap-2 p-4 lg:p-5" aria-label="What fits now" data-testid="food-fits">
      <TileTitle>What fits now</TileTitle>
      <p className="m-0 text-[15px]" data-testid="fits-left">
        {kcalLeft > 0 ? `${whole(kcalLeft)} kcal left${proteinLeft !== undefined ? ` and ${oneDecimal(proteinLeft)} g protein to go` : ''}.` : `You are ${whole(-kcalLeft)} kcal past today's target.`}
      </p>
      {kcalLeft > 0 ? (
        picks.length ? (
          <ul className="m-0 flex list-none flex-col p-0" data-testid="fits-list">
            {picks.map((f) => (
              <li key={f.id} className="flex flex-col border-t border-line py-2 first:border-t-0" data-testid="fits-row">
                <span className="text-[15px]">{f.name}</span>
                <span className="text-[13px] text-ash">{portionFigures(f.nutrition)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-[13px] text-ash">None of your saved meals fit what is left.</p>
        )
      ) : null}
      {session?.online ? (
        <div>
          <Button variant="outline" onClick={() => session.ask(ASK_NEXT)} data-testid="food-ask">
            Ask Claude what to eat
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function Week({ end, today, targets }: { end: string; today: string; targets: Targets | undefined }) {
  const meals = useWeekMeals(end);
  if (!meals) return null;
  const rows = weekRows(meals, end);
  const avg = weekAverages(rows);
  const kcalT = targetOf(targets, 'kcal');
  const protT = targetOf(targets, 'proteinG');
  return (
    <section className="tile flex flex-col gap-2 p-4 lg:p-5" aria-label="Last 7 days" data-testid="food-week">
      <TileTitle note={avg.days ? `${avg.days} of 7 days logged` : undefined}>Last 7 days</TileTitle>
      <ul className="m-0 flex list-none flex-col p-0">
        {rows.map((r) => (
          <li key={r.date} className="border-t border-line first:border-t-0" data-testid="week-row">
            <Link to={r.date === today ? '/food' : `/food/${r.date}`} className="flex min-h-12 items-center gap-3 py-2 text-chalk no-underline" aria-label={`Open ${dayName(r.date)}`}>
              <span className="w-24 shrink-0 text-[13px] text-ash">{dayLabel(r.date, today) === 'Today' ? 'Today' : dayName(r.date)}</span>
              <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                {r.kcal !== undefined ? (
                  <>
                    <span className="text-[13px]">
                      <span className="figure text-[15px]">{whole(r.kcal)}</span> kcal
                      {r.proteinG !== undefined ? (
                        <>
                          , <span className="figure text-[15px]">{oneDecimal(r.proteinG)}</span> g protein
                        </>
                      ) : null}
                    </span>
                    {kcalT ? <RoundBar value={r.kcal} max={kcalT} thin /> : null}
                  </>
                ) : (
                  <span className="text-[13px] text-ash">{r.portions ? 'no calories yet' : 'nothing logged'}</span>
                )}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {avg.days ? (
        <p className="m-0 text-[13px] text-ash" data-testid="week-average">
          {`Average over logged days: ${whole(avg.kcal ?? 0)} kcal${avg.proteinG !== undefined ? `, ${oneDecimal(avg.proteinG)} g protein` : ''}${kcalT ? ` (target ${whole(kcalT)} kcal` : ''}${kcalT && protT ? `, ${whole(protT)} g protein)` : kcalT ? ')' : ''}.`}
        </p>
      ) : (
        <p className="m-0 text-[13px] text-ash">Nothing with calories in these 7 days yet.</p>
      )}
    </section>
  );
}

/** One day of food: totals against targets, the portions, what fits now (today only), the week. */
export function DayView({ date }: { date: string }) {
  const today = useToday();
  const targets = useTargets();
  const portions = usePortions(date);
  const [openId, setOpenId] = useState<string | null>(null);
  const [removed, setRemoved] = useState<{ meal: Meal; name: string } | null>(null);
  useEffect(() => {
    if (!removed) return;
    const t = setTimeout(() => setRemoved(null), 15_000);
    return () => clearTimeout(t);
  }, [removed]);
  useEffect(() => {
    setOpenId(null);
    setRemoved(null);
  }, [date]);

  if (!portions) return <Page>{null}</Page>;
  const open = openId ? portions.find((p) => p.meal.id === openId) : undefined;
  const remove = async (p: Portion) => {
    await mealRepo.remove(p.meal.id);
    setOpenId(null);
    setRemoved({ meal: p.meal, name: portionName(p.name, p.meal.count) });
  };

  return (
    <Page>
      <Targets4 date={date} portions={portions} targets={targets} />
      <Slots portions={portions} isToday={date === today} onOpen={(p) => setOpenId(p.meal.id)} />
      {removed ? (
        <div role="status" className="tile flex items-center justify-between gap-3 p-3 pl-4" data-testid="food-removed">
          <span className="min-w-0 truncate">Removed {removed.name}.</span>
          <Button
            variant="outline"
            onClick={() => {
              void restoreMeal(removed.meal);
              setRemoved(null);
            }}
            data-testid="food-undo"
          >
            Undo
          </Button>
        </div>
      ) : null}
      {date === today && targets ? <WhatFits portions={portions} targets={targets} /> : null}
      <MicrosTiles date={date} />
      <Week end={date} today={today} targets={targets} />
      <p className="m-0 text-[13px] text-ash">
        <Link to="/vault/meals" className="link" data-testid="food-saved-link">
          Saved meals
        </Link>
        , with their usual portions.
      </p>
      {open ? <PortionSheet portion={open} onClose={() => setOpenId(null)} onRemove={(p) => void remove(p)} /> : null}
    </Page>
  );
}
