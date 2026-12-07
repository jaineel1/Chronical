/**
 * Food as Claude sees it: today's portions and macros against the targets, corrections by talking
 * (`mealFixes`), a `food` look, and how to guide. Logging itself is the console's `log` field `meals`.
 * See console/partTypes.ts.
 */
import { db } from '@/data/db';
import { profileRepo, MEAL_SLOTS, mealRepo } from '@/data/repo';
import type { Meal, MealSlot, Nutrition } from '@/data/types';
import type { AssistantPart, PartRun } from '@/features/console/partTypes';
import { matchName, plainName } from '@/features/console/match';
import { boolOf, dayKeyOf, given, list, ranged, str, type Raw } from '@/features/console/raw';
import { addDays, daysBetween } from '@/lib/dates';
import { parseMicros } from '@/lib/intake/micros';
import { portionName, scaleNutrition, scalePortion } from '@/lib/nutrition';
import { SLOTS, dayName, dayTotals, figureOf, measures, oneDecimal, portionFigures, targetOf, weekAverages, weekRows, whole, type Targets } from './lib/day';

/** Fixes one call may carry. */
export const FIX_MAX = 12;
/** Days one look may span. */
export const RANGE_MAX = 31;
const FOOD_HITS = 12;

interface Row {
  meal: Meal;
  name: string;
}

async function rowsOn(date: string): Promise<Row[]> {
  const meals = await mealRepo.forDate(date);
  const foods = await db.foods.bulkGet(meals.map((m) => m.foodId));
  return meals.map((meal, i) => ({ meal, name: foods[i]?.name ?? 'Something' }));
}

const cap = (s: string) => `${s[0]!.toUpperCase()}${s.slice(1)}`;

/** The slot a spoken word means, or undefined. */
function slotOf(v: unknown): MealSlot | undefined {
  const s = str(v, 12)?.toLowerCase();
  if (!s) return undefined;
  const alias = s === 'snacks' ? 'snack' : s;
  return MEAL_SLOTS.find((x) => x === alias);
}

type Change = { nutrition?: Nutrition; count?: number | null };

async function fixOne(e: Raw, run: PartRun, cache: Map<string, Row[]>): Promise<void> {
  const name = str(e.name, 80);
  if (!name) {
    run.problem('Each mealFixes item needs the name of the food; one was skipped.');
    return;
  }
  let date = run.date;
  if (given(e.date)) {
    const d = dayKeyOf(e.date, run.date);
    if (!d || d > run.date) {
      run.problem(`date for ${name} is 'today', 'yesterday' or a past YYYY-MM-DD; ${String(e.date)} was not used and nothing changed.`);
      return;
    }
    date = d;
  }
  const when = date === run.date ? 'today' : dayName(date);
  if (!cache.has(date)) cache.set(date, await rowsOn(date));
  let rows = cache.get(date)!;
  if (given(e.slot)) {
    const slot = slotOf(e.slot);
    if (!slot) {
      run.problem(`slot for ${name} is breakfast, lunch, dinner or snack; ${String(e.slot)} was not used and nothing changed.`);
      return;
    }
    rows = rows.filter((r) => r.meal.slot === slot);
  }
  const m = matchName(rows, (r) => r.name, name);
  if (m.kind === 'none') {
    const all = (cache.get(date) ?? []).map((r) => r.name);
    run.problem(`No portion called "${name}" is logged ${when}.${all.length ? ` Logged ${when}: ${[...new Set(all)].slice(0, 10).join(', ')}.` : ' Nothing is logged that day.'}`);
    return;
  }
  if (m.kind === 'many') {
    const which = rows
      .filter((r) => m.names.includes(r.name))
      .sort((a, b) => MEAL_SLOTS.indexOf(a.meal.slot) - MEAL_SLOTS.indexOf(b.meal.slot))
      .map((r) => `${r.name} (${r.meal.slot})`);
    run.problem(`"${name}" could be ${which.join(' or ')} ${when}. Ask which, then repeat the fix with that slot.`);
    return;
  }
  const { meal, name: foodName } = m.item;
  const label = portionName(foodName, meal.count);

  if (boolOf(e.remove) === true) {
    await mealRepo.remove(meal.id);
    cache.set(date, (cache.get(date) ?? []).filter((r) => r.meal.id !== meal.id));
    run.keep(`Removed ${label}${date === run.date ? '' : ` (${dayName(date)})`}`);
    return;
  }

  // Read the new numbers; a bad one is a problem and is left out.
  const bounds: [string, number, number, keyof Nutrition | 'count'][] = [
    ['grams', 1, 5000, 'grams'],
    ['kcal', 0, 6000, 'kcal'],
    ['proteinG', 0, 500, 'proteinG'],
    ['carbsG', 0, 1000, 'carbsG'],
    ['fatG', 0, 500, 'fatG'],
    ['count', 0.1, 100, 'count'],
  ];
  const given_: Partial<Record<keyof Nutrition | 'count', number>> = {};
  for (const [field, lo, hi, key] of bounds) {
    if (!given(e[field])) continue;
    const v = ranged(e[field], lo, hi);
    if (v === undefined) run.problem(`${field} for ${foodName} has to be a number from ${lo} to ${hi}; ${String(e[field])} was not used.`);
    else given_[key] = key === 'kcal' ? Math.round(v) : Math.round(v * 10) / 10;
  }
  const macros = (['kcal', 'proteinG', 'carbsG', 'fatG'] as const).filter((k) => given_[k] !== undefined);
  const change: Change = {};
  if (macros.length || given_.grams !== undefined) {
    if (meal.nutritionFrom === 'you') {
      run.problem(`${label}: he typed those numbers himself, so they were left. Ask before changing them, or he can edit the portion on the Food screen.`);
      return;
    }
    const base = meal.nutrition ?? {};
    if (macros.length) {
      change.nutrition = { ...base, ...(given_.grams !== undefined ? { grams: given_.grams } : {}) };
      for (const k of macros) change.nutrition[k] = given_[k];
    } else {
      change.nutrition = base.grams ? scaleNutrition(base, given_.grams) : { ...base, grams: given_.grams };
    }
  } else if (given_.count !== undefined && meal.nutrition && meal.nutrition.kcal !== undefined && given_.count !== meal.count) {
    if (meal.nutritionFrom === 'you') {
      run.problem(`${label}: he typed those numbers himself, so only the count was changed and the numbers stayed.`);
    } else if (meal.count) change.nutrition = scalePortion(meal.nutrition, meal.count, { count: given_.count });
    else run.problem(`${label} had no count, so its numbers were not rescaled for ${given_.count}. Send the new numbers as well.`);
  }
  if (given_.count !== undefined) change.count = given_.count;
  // Micros on a fix replace the portion's micros. They are an estimate beside his numbers, never over them.
  const read = parseMicros(e.micros);
  for (const p of read.problems) run.problem(`${foodName}: ${p}`);
  // With nothing else changed, the portion keeps whose numbers it has.
  const microsOnly = !!read.micros && !change.nutrition;
  if (read.micros) change.nutrition = { ...(change.nutrition ?? meal.nutrition ?? {}), micros: read.micros };

  if (!change.nutrition && change.count === undefined) {
    const touched = bounds.some(([f]) => given(e[f])) || given(e.micros);
    if (!touched) run.problem(`${label}: a fix needs remove true, a count, grams or numbers; nothing changed.`);
    return;
  }
  if (change.nutrition) await mealRepo.setNutrition(meal.id, change.nutrition, microsOnly ? (meal.nutritionFrom ?? 'claude') : 'claude');
  if (change.count !== undefined && change.count !== null) await mealRepo.setCount(meal.id, change.count);
  const now = change.nutrition ?? meal.nutrition;
  const shown = portionName(foodName, change.count ?? meal.count);
  run.keep(`${shown}${date === run.date ? '' : ` (${dayName(date)})`}: ${portionFigures(now) || 'updated'}`);
  // Later fixes in the same call see the new numbers.
  cache.set(date, await rowsOn(date));
}

async function runFixes(input: Raw, run: PartRun): Promise<void> {
  if (!given(input.mealFixes)) return;
  const items = list(Array.isArray(input.mealFixes) ? input.mealFixes : [input.mealFixes]);
  if (!items.length) {
    run.problem('mealFixes is a list of items, each with the food name; nothing changed.');
    return;
  }
  if (items.length > FIX_MAX) run.problem(`Only ${FIX_MAX} fixes a call; the last ${items.length - FIX_MAX} were skipped.`);
  const cache = new Map<string, Row[]>();
  for (const e of items.slice(0, FIX_MAX)) await fixOne(e, run, cache);
}

/* ---------------------------------- reading ---------------------------------- */

async function targetsOf(): Promise<Targets | undefined> {
  return (await profileRepo.get())?.settings.targets;
}

/** "1,240 kcal, P 62, C 150, F 40". */
function totalsLine(n: Nutrition): string {
  return portionFigures({ ...n, grams: undefined }) || 'nothing yet';
}

function targetsLine(targets: Targets | undefined): string {
  const bits: string[] = [];
  for (const [k, label] of [['kcal', 'kcal'], ['proteinG', 'protein g'], ['carbsG', 'carbs g'], ['fatG', 'fat g']] as const) {
    const t = targetOf(targets, k);
    if (t !== undefined) bits.push(k === 'kcal' ? `${whole(t)} kcal` : `${whole(t)} ${label}`);
  }
  return bits.length ? bits.join(', ') : 'none set';
}

function leftLine(total: Nutrition, targets: Targets | undefined): string {
  const bits: string[] = [];
  for (const m of measures(total, targets)) {
    if (m.left === undefined) continue;
    const n = figureOf(m.key, Math.abs(m.left));
    const unit = m.key === 'kcal' ? 'kcal' : `g ${m.label.toLowerCase()}`;
    bits.push(m.left >= 0 ? `${n} ${unit} left` : `${n} ${unit} over`);
  }
  return bits.join(', ');
}

async function lookDay(date: string, today: string): Promise<string> {
  const rows = await rowsOn(date);
  const targets = await targetsOf();
  const head = `Food ${dayName(date)}${date === today ? ' (today)' : ''}`;
  if (!rows.length) return `${head}: nothing logged.${targetOf(targets, 'kcal') ? ` Targets: ${targetsLine(targets)}.` : ''}`;
  const lines = [`${head}: ${rows.length} ${rows.length === 1 ? 'portion' : 'portions'}, in the order eaten.`];
  for (const { slot, label } of SLOTS) {
    for (const r of rows.filter((x) => x.meal.slot === slot)) {
      const src = r.meal.nutrition?.kcal === undefined ? 'no calories yet' : r.meal.nutritionFrom === 'you' ? 'his numbers' : r.meal.nutritionFrom === 'claude' ? 'estimate' : '';
      lines.push(`- ${label}: ${portionName(r.name, r.meal.count)}${r.meal.nutrition ? `, ${portionFigures(r.meal.nutrition)}` : ''}${src ? ` (${src})` : ''}`);
    }
  }
  const t = dayTotals(rows.map((r) => r.meal));
  lines.push(`Total: ${totalsLine(t.total)}${t.portions > t.counted ? ` (${t.portions - t.counted} without calories, so the total runs low)` : ''}.`);
  lines.push(`Targets: ${targetsLine(targets)}.${leftLine(t.total, targets) ? ` ${cap(leftLine(t.total, targets))}.` : ''}`);
  return lines.join('\n');
}

async function lookRange(from: string, to: string): Promise<string> {
  const meals = await db.meals.where('date').between(from, to, true, true).toArray();
  const targets = await targetsOf();
  const days = daysBetween(from, to) + 1;
  const lines = [`Food ${dayName(from)} to ${dayName(to)}, per day (a day with nothing logged is not counted in the average):`];
  const rows = Array.from({ length: days }, (_, i) => {
    const date = addDays(from, i);
    const day = meals.filter((m) => m.date === date);
    const { total, counted } = dayTotals(day);
    return { date, portions: day.length, kcal: counted ? total.kcal : undefined, proteinG: counted ? total.proteinG : undefined };
  });
  for (const r of rows) {
    lines.push(`- ${dayName(r.date)}: ${r.kcal !== undefined ? `${whole(r.kcal)} kcal${r.proteinG !== undefined ? `, P ${oneDecimal(r.proteinG)}` : ''} (${r.portions} ${r.portions === 1 ? 'portion' : 'portions'})` : r.portions ? 'no calories yet' : 'nothing logged'}`);
  }
  const avg = weekAverages(rows);
  lines.push(avg.days ? `Average over ${avg.days} logged ${avg.days === 1 ? 'day' : 'days'}: ${whole(avg.kcal ?? 0)} kcal${avg.proteinG !== undefined ? `, P ${oneDecimal(avg.proteinG)}` : ''}. Targets: ${targetsLine(targets)}.` : `Nothing with calories logged in these days. Targets: ${targetsLine(targets)}.`);
  return lines.join('\n');
}

async function lookSaved(query: string): Promise<string> {
  const q = plainName(query);
  const words = q.split(' ').filter(Boolean);
  const foods = (await db.foods.orderBy('name').toArray()).filter((f) => {
    const n = plainName(f.name);
    return words.every((w) => n.includes(w)) || tags(f.tags).some((t) => plainName(t).includes(q));
  });
  if (!foods.length) return `No saved food matches "${query}". He has not logged it before, so estimate it.`;
  const lines = [`Saved foods matching "${query}" (${Math.min(foods.length, FOOD_HITS)} of ${foods.length}), with the usual portion:`];
  for (const f of foods.slice(0, FOOD_HITS)) {
    lines.push(`- ${f.name}${f.count ? ` (${f.count} ${f.count === 1 ? 'piece' : 'pieces'})` : ''}: ${f.nutrition ? portionFigures(f.nutrition) : 'no numbers saved'}${f.nutritionFrom === 'you' ? ' (his numbers)' : ''}`);
  }
  return lines.join('\n');
}

const tags = (t: string[] | undefined) => t ?? [];

async function lookFood(input: Raw, at: { date: string }): Promise<string> {
  const query = str(input.query, 80);
  if (query) return lookSaved(query);
  if (given(input.from) || given(input.to)) {
    const to = given(input.to) ? dayKeyOf(input.to, at.date) : at.date;
    const from = given(input.from) ? dayKeyOf(input.from, at.date) : to ? addDays(to, -6) : undefined;
    if (!from || !to) throw new Error("from and to are 'today', 'yesterday' or YYYY-MM-DD.");
    if (to < from) throw new Error('to is before from.');
    if (to > at.date) throw new Error('Nothing is logged for days ahead.');
    if (daysBetween(from, to) + 1 > RANGE_MAX) throw new Error(`Ask for at most ${RANGE_MAX} days at a time.`);
    return lookRange(from, to);
  }
  const date = given(input.date) ? dayKeyOf(input.date, at.date) : at.date;
  if (!date) throw new Error("date is 'today', 'yesterday' or YYYY-MM-DD.");
  if (date > at.date) throw new Error('Nothing is logged for a day ahead.');
  return lookDay(date, at.date);
}

async function context(at: { date: string }): Promise<string | undefined> {
  const targets = await targetsOf();
  const hasTargets = ['kcal', 'proteinG', 'carbsG', 'fatG'].some((k) => targetOf(targets, k as 'kcal') !== undefined);
  const week = await db.meals.where('date').between(addDays(at.date, -6), at.date, true, true).toArray();
  if (!hasTargets && !(week.length || (await db.meals.count()))) return undefined;
  const today = week.filter((m) => m.date === at.date);
  const t = dayTotals(today);
  const lines = ['## Food today'];
  if (!today.length) lines.push('Nothing logged yet today.');
  else lines.push(`Eaten: ${totalsLine(t.total)} in ${today.length} ${today.length === 1 ? 'portion' : 'portions'}${t.portions > t.counted ? `, ${t.portions - t.counted} without calories` : ''}.`);
  lines.push(hasTargets ? `Targets: ${targetsLine(targets)}.${today.length ? ` ${cap(leftLine(t.total, targets))}.` : ''}` : 'No targets set: propose some only if he asks what to aim for.');
  const avg = weekAverages(weekRows(week, at.date));
  if (avg.days) lines.push(`Last 7 days, average of ${avg.days} logged: ${whole(avg.kcal ?? 0)} kcal${avg.proteinG !== undefined ? `, P ${oneDecimal(avg.proteinG)}` : ''}.`);
  return lines.join('\n').replace(/\.\./g, '.');
}

const RULES = `- Every food he names goes in at once with log meals: grams and kcal, proteinG, carbsG, fatG, a careful estimate from the portion he described. Ask only when the portion is truly unclear.
- After logging, say the running total and what is left in one short sentence.
- A correction ("it was three, not two") is mealFixes on that portion, never a second meal.
- Asked what to eat: recommend from what is left, his saved foods (look food with query) and what he has said he eats.
- A target he did not ask for is proposed, never set.`;

const TOOL_NOTES = `log: mealFixes [{name, slot, date, grams, count, kcal, proteinG, carbsG, fatG, micros, remove}] corrects portions already logged, found by the food's name (add slot when two share a name; date defaults to today). remove true takes one out; numbers replace its numbers; grams or count alone rescale it. Numbers he typed himself are left alone.
look food: date for one day's portions and totals, from and to for per-day totals and averages, query for his saved foods and their usual portion.`;

const SPACE_RULES = `He is looking at his food. Stay on food here: what he ate, what is left, what to eat next. Anything he says he ate goes in at once with log meals; a correction goes through mealFixes. Give the number that matters first (calories and protein left), then one suggestion. Keep it short, and leave other areas alone unless he turns to them.`;

export const foodPart: AssistantPart = {
  id: 'food',
  shelf: { label: 'Food', path: '/food' },
  fields: { log: { mealFixes: { type: 'array', items: { type: 'object' } } } },
  run: { log: runFixes },
  looks: { food: lookFood },
  screens: { food: { path: '/food', label: 'Food' } },
  describe: { log: 'mealFixes corrects a portion already logged: new grams or numbers, or remove.', look: 'food: a day of portions with macros, per-day totals, or his saved foods.' },
  toolNotes: TOOL_NOTES,
  rules: { title: 'Food', body: RULES },
  context,
  space: {
    path: '/food',
    label: 'the Food screen',
    rules: SPACE_RULES,
    async note(pathname, at) {
      const m = /^\/food\/(\d{4}-\d{2}-\d{2})\/?$/.exec(pathname);
      if (!m || !m[1] || m[1] >= at.date) return undefined;
      return `The screen shows ${dayName(m[1])}, not today. Fix its portions with mealFixes and date ${m[1]}; new food still logs to today.`;
    },
  },
  examples: {
    setup: async () => {
      // Nothing to prepare: an example fix that finds no portion is a problem sentence, not a failure.
    },
    log: { mealFixes: [{ name: 'Dal rice', slot: 'lunch', date: 'today', grams: 300, count: 2, kcal: 450, proteinG: 18, carbsG: 70, fatG: 9, remove: false }] },
    looks: [{ what: 'food' }, { what: 'food', date: 'yesterday' }, { what: 'food', from: 'yesterday', to: 'today' }, { what: 'food', query: 'dal' }],
  },
};
