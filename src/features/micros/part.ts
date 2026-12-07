/**
 * Micronutrients and supplements as Claude sees them: the supplements he takes (`plan.supplements`),
 * targets of his own (`plan.microTargets`), a `micros` look, and how to talk about them. The micros of
 * a meal travel with the console's `log` field `meals`. See console/partTypes.ts.
 */
import { db } from '@/data/db';
import { profileRepo } from '@/data/repo';
import { SUPPLEMENT_DOSE_CHARS, SUPPLEMENT_MAX, SUPPLEMENT_NAME_CHARS, supplementRepo } from '@/data/supplementRepo';
import type { Nutrition, Supplement } from '@/data/types';
import type { AssistantPart, PartRun } from '@/features/console/partTypes';
import { matchName } from '@/features/console/match';
import { boolOf, dayKeyOf, given, list, ranged, str, type Raw } from '@/features/console/raw';
import { dayName, portionFigures } from '@/features/food/lib/day';
import { MICRO_KEYS, microFigure, microList, microRows, overText, parseMicros, type MicroRow } from '@/lib/intake/micros';
import { fillFood, readMissing } from './backfill';
import { SLOT_WORDS, readMicroDay, type MicroDay } from './read';

/** The slot a spoken word means, or undefined. */
export function slotOf(v: unknown): Supplement['slot'] | undefined {
  const s = str(v, 24)?.toLowerCase();
  if (!s) return undefined;
  if (/both|twice|and/.test(s)) return 'both';
  if (/^(am|morning|breakfast|day)$/.test(s)) return 'am';
  if (/^(pm|night|evening|bed|bedtime|dinner)$/.test(s)) return 'pm';
  return undefined;
}

async function runSupplements(input: Raw, run: PartRun): Promise<void> {
  if (!given(input.supplements)) return;
  const items = list(Array.isArray(input.supplements) ? input.supplements : [input.supplements]);
  if (!items.length) {
    run.problem('supplements is a list of items, each with the name of the supplement; nothing changed.');
    return;
  }
  for (const e of items.slice(0, SUPPLEMENT_MAX)) {
    const name = str(e.name, SUPPLEMENT_NAME_CHARS);
    if (!name) {
      run.problem('Each supplements item needs the name on the pack; one was skipped.');
      continue;
    }
    const active = await supplementRepo.listActive();
    const m = matchName(active, (s) => s.name, name);
    if (m.kind === 'many') {
      run.problem(`"${name}" could be ${m.names.join(' or ')}. Ask which, then send it again with that name.`);
      continue;
    }
    if (boolOf(e.remove) === true) {
      if (m.kind === 'none') run.problem(`He has no supplement called "${name}", so nothing was removed.`);
      else {
        await supplementRepo.archive(m.item.id);
        run.keep(`Supplement removed: ${m.item.name} (the days it was taken on keep it)`);
      }
      continue;
    }
    const read = parseMicros(e.micros);
    for (const p of read.problems) run.problem(`${name}: ${p}`);
    const slot = given(e.slot) ? slotOf(e.slot) : undefined;
    if (given(e.slot) && !slot) run.problem(`slot for ${name} is morning, night or both; ${String(e.slot).slice(0, 20)} was not used.`);
    const dose = str(e.dose, SUPPLEMENT_DOSE_CHARS);
    if (m.kind === 'one') {
      const change: { slot?: Supplement['slot']; dose?: string; micros?: Supplement['micros'] } = {};
      if (slot) change.slot = slot;
      if (dose) change.dose = dose;
      if (read.micros) change.micros = read.micros;
      if (!Object.keys(change).length) {
        run.problem(`${m.item.name} is already among his supplements, and nothing new was given for it.`);
        continue;
      }
      await supplementRepo.update(m.item.id, change);
      const now = { ...m.item, ...change };
      run.keep(`Supplement updated: ${line(now)}`);
      continue;
    }
    if (active.length >= SUPPLEMENT_MAX) {
      run.problem(`He already has ${SUPPLEMENT_MAX} supplements; ${name} was not added. Remove one he no longer takes first.`);
      continue;
    }
    if (!slot) {
      run.problem(`${name} was not added: say whether he takes it in the morning, at night or both (slot).`);
      continue;
    }
    const row = await supplementRepo.add({ name, slot, dose, micros: read.micros });
    run.keep(`Supplement added: ${line(row)}${read.micros ? '' : '. No amounts yet: ask for the label'}`);
  }
}

/** "Vitamin D3 (1 capsule, morning): Vitamin D 25 mcg". */
export function line(s: Pick<Supplement, 'name' | 'slot' | 'dose' | 'micros'>): string {
  const held = microList(s.micros);
  return `${s.name} (${s.dose ? `${s.dose}, ` : ''}${SLOT_WORDS[s.slot]})${held ? `: ${held}` : ''}`;
}

async function runTargets(input: Raw, run: PartRun): Promise<void> {
  if (!given(input.microTargets)) return;
  const read = parseMicros(input.microTargets);
  for (const p of read.problems) run.problem(`microTargets: ${p}`);
  if (!read.micros) {
    if (!read.problems.length) run.problem('microTargets needs at least one amount above zero; nothing changed.');
    return;
  }
  await profileRepo.updateSettingsWith((cur) => ({ microTargets: { ...cur.microTargets, ...read.micros } }));
  run.keep(`His own daily target: ${microList(read.micros)}`);
}

/** Saved meals one call may fill. */
export const FILL_MAX = 20;
/** Saved meals one look lists. */
export const MISSING_MAX = 20;

/** The numbers of a usual portion from a tool item; undefined without calories. */
function estimateOf(e: Raw): Nutrition | undefined {
  const kcal = ranged(e.kcal, 0, 6000);
  if (kcal === undefined) return undefined;
  const n: Nutrition = { kcal: Math.round(kcal) };
  const grams = ranged(e.grams, 1, 5000);
  if (grams !== undefined) n.grams = Math.round(grams);
  for (const [from, k, hi] of [['protein', 'proteinG', 500], ['carbs', 'carbsG', 1000], ['fat', 'fatG', 500]] as const) {
    const v = ranged(e[from] ?? e[k], 0, hi);
    if (v !== undefined) n[k] = Math.round(v * 10) / 10;
  }
  return n;
}

async function runFill(input: Raw, run: PartRun): Promise<void> {
  if (!given(input.foodNumbers)) return;
  const items = list(Array.isArray(input.foodNumbers) ? input.foodNumbers : [input.foodNumbers]);
  if (!items.length) {
    run.problem('foodNumbers is a list of items, each with the name of a saved meal; nothing changed.');
    return;
  }
  if (items.length > FILL_MAX) run.problem(`Only ${FILL_MAX} saved meals a call; the last ${items.length - FILL_MAX} were skipped. Send them in the next call.`);
  const foods = await db.foods.toArray();
  let meals = 0;
  let portions = 0;
  const names: string[] = [];
  for (const e of items.slice(0, FILL_MAX)) {
    const name = str(e.name, 80);
    if (!name) {
      run.problem('Each foodNumbers item needs the name of the saved meal; one was skipped.');
      continue;
    }
    const m = matchName(foods, (f) => f.name, name);
    if (m.kind !== 'one') {
      run.problem(m.kind === 'none' ? `No saved meal is called "${name}"; use the names look micros lists.` : `"${name}" could be ${m.names.slice(0, 4).join(' or ')}; send the exact name.`);
      continue;
    }
    const read = parseMicros(e.micros);
    for (const p of read.problems) run.problem(`${m.item.name}: ${p}`);
    const r = await fillFood(m.item, estimateOf(e), read.micros);
    if (!r.numbers && !r.micros && !r.portionsNumbers && !r.portionsMicros) {
      run.problem(`${m.item.name}: nothing was missing that these numbers fill${m.item.nutrition?.kcal === undefined && !given(e.kcal) ? ' (it has no calories: send kcal and the macros for its usual portion)' : ''}.`);
      continue;
    }
    meals++;
    portions += Math.max(r.portionsNumbers, r.portionsMicros);
    names.push(m.item.name);
  }
  if (meals) run.keep(`Older meals filled in: ${meals} saved ${meals === 1 ? 'meal' : 'meals'}, ${portions} ${portions === 1 ? 'portion' : 'portions'} (${names.slice(0, 6).join(', ')}${names.length > 6 ? ', ...' : ''})`);
}

async function lookMissing(): Promise<string> {
  const all = await readMissing();
  if (!all.length) return 'Every saved meal and every portion logged has its calories and its micronutrients. Nothing is left to fill in.';
  const lines = [`${all.length} saved ${all.length === 1 ? 'meal lacks' : 'meals lack'} numbers${all.length > MISSING_MAX ? `; the ${MISSING_MAX} most eaten are listed, ask again after filling these` : ''}. For each, the usual portion and what is missing:`];
  for (const f of all.slice(0, MISSING_MAX)) {
    const usual = `${f.food.count ? `${f.food.count} ${f.food.count === 1 ? 'piece' : 'pieces'}, ` : ''}${portionFigures({ ...f.food.nutrition, micros: undefined }) || 'size unknown'}`;
    const lacks = [f.needsNumbers ? 'calories and macros' : '', f.needsMicros ? 'micros' : ''].filter(Boolean).join(' and ');
    lines.push(`- ${f.food.name} (${usual}; eaten ${f.portions} ${f.portions === 1 ? 'time' : 'times'}): ${lacks}`);
  }
  return lines.join('\n');
}

async function runPlan(input: Raw, run: PartRun): Promise<void> {
  await runSupplements(input, run);
  await runTargets(input, run);
  await runFill(input, run);
}

/* ---------------------------------- reading ---------------------------------- */

function rowLine(r: MicroRow): string {
  const parts = r.supp > 0 ? ` (food ${microFigure(r.food)}, supplements ${microFigure(r.supp)})` : '';
  const of = r.target === undefined ? '' : r.spec.ceiling && !r.ownTarget ? `, ${r.pct}% of the ${microFigure(r.target)} ${r.spec.unit} ceiling` : `, ${r.pct}% of ${r.ownTarget ? 'his target' : 'the daily value'} ${microFigure(r.target)} ${r.spec.unit}`;
  return `- ${r.spec.label}: ${microFigure(r.total)} ${r.spec.unit}${parts}${of}${r.over ? ' ABOVE THE UPPER LIMIT' : ''}`;
}

function stackLines(day: MicroDay, today: boolean): string[] {
  if (!day.stack.length) return ['Supplements: none on file.'];
  return [
    `Supplements (${today ? 'ticked so far' : 'that day'}: morning ${day.taken.am ? 'yes' : 'no'}, night ${day.taken.pm ? 'yes' : 'no'}):`,
    ...day.stack.map((i) => `- ${line(i.supplement)}${i.supplement.micros ? '' : ' (no amounts on file)'}`),
  ];
}

async function lookMicros(input: Raw, at: { date: string }): Promise<string> {
  if (str(input.query, 20)?.toLowerCase() === 'missing') return lookMissing();
  const date = given(input.date) ? dayKeyOf(input.date, at.date) : at.date;
  if (!date) throw new Error("date is 'today', 'yesterday' or YYYY-MM-DD.");
  if (date > at.date) throw new Error('Nothing is logged for a day ahead.');
  const day = await readMicroDay(date);
  const rows = microRows(day.food, day.supp, day.own);
  const lines = [`Micronutrients ${dayName(date)}${date === at.date ? ' (today, so far)' : ''}, estimates:`];
  if (!rows.some((r) => r.total > 0)) lines.push(day.portions ? 'The portions logged carry no micronutrient amounts.' : 'Nothing logged.');
  else lines.push(...rows.map(rowLine));
  if (day.portions > day.withMicros && day.withMicros > 0) lines.push(`${day.portions - day.withMicros} of ${day.portions} portions carry no amounts, so the food side runs low.`);
  lines.push(...stackLines(day, date === at.date));
  return lines.join('\n');
}

async function context(at: { date: string }): Promise<string | undefined> {
  const day = await readMicroDay(at.date);
  const rows = microRows(day.food, day.supp, day.own).filter((r) => r.total > 0);
  if (!day.stack.length && !rows.length) return undefined;
  const lines = ['## Micronutrients today', ...stackLines(day, true)];
  const over = rows.filter((r) => r.over);
  for (const r of over) lines.push(`Above the upper limit: ${overText(r)}`);
  if (rows.length) {
    const high = rows.filter((r) => r.pct !== undefined && !r.spec.ceiling && r.pct >= 100).map((r) => r.spec.label);
    const low = rows.filter((r) => r.pct !== undefined && !r.spec.ceiling && r.pct < 50).map((r) => `${r.spec.label} ${r.pct}%`);
    lines.push(`So far (food and supplements, estimates): ${high.length ? `at or past the daily value: ${high.join(', ')}. ` : ''}${low.length ? `Under half: ${low.join(', ')}.` : ''}`.trim());
  }
  return lines.join('\n');
}

const RULES = `- With every meal you log, add micros: your estimate of what that portion holds, only the nutrients it carries a real amount of. Estimates, like the macros; say so when he asks how sure they are.
- A supplement he names or shows a label of is filed with supplements: one dose as the label states it, and the check it goes with. Never guess a label: without the amounts, file the name and ask for the label or a photo. A supplement counts on the days its check is ticked.
- Percentages are of the daily values printed on labels, one set for all adults: iron's 18 mg is set for women, an adult man needs about 8. A target he gives you is filed with microTargets.
- One day under a value means nothing. Low across a week: name two foods he eats that carry it. Never tell him to start, stop or change the dose of a supplement or medicine.
- Asked to fill in older meals: look micros with query missing, then send foodNumbers for every saved meal it lists, estimated for the usual portion shown, and look again until nothing is left. Say in one line how many were filled.
- Above an upper limit: say it once, plainly, with the two numbers, and that a doctor or pharmacist should look at what he takes. Do not repeat it every day.`;

const TOOL_NOTES = `log: every meals item also takes micros, an object of amounts for that portion with these exact names (the unit is in the name): ${MICRO_KEYS}. Vitamin D in IU is divided by 40 for mcg. Leave out what the food barely has.
plan: supplements [{name, slot, dose, micros, remove}] keeps what he takes: name as on the pack; slot morning, night or both (the supplements check it is ticked with); dose in his words ("1 tablet"); micros what ONE dose holds, same names; remove true when he stops. Sent again by name, it is updated. microTargets {same names} sets his own daily target for a nutrient. foodNumbers [{name, grams, kcal, protein, carbs, fat, micros}] fills in saved meals from before: name exactly as listed, the numbers for ONE usual portion (kcal and the macros in grams only where calories are missing). Every portion of that meal ever logged gets what it lacks, scaled to its size; nothing already there is changed. At most 20 a call.
look micros: a day's amounts from food and supplements against the daily values, and his supplements (date, default today); query missing lists the saved meals that still lack calories or micros.`;

export const microsPart: AssistantPart = {
  id: 'micros',
  shelf: { label: 'Food', path: '/food' },
  fields: { plan: { supplements: { type: 'array', items: { type: 'object' } }, microTargets: { type: 'object' }, foodNumbers: { type: 'array', items: { type: 'object' } } } },
  run: { plan: runPlan },
  looks: { micros: lookMicros },
  describe: { plan: 'supplements keeps the supplements he takes and what a dose holds; microTargets his own daily targets.', look: 'micros: a day of vitamins and minerals from food and supplements.' },
  toolNotes: TOOL_NOTES,
  rules: { title: 'Micronutrients and supplements', body: RULES },
  context,
  examples: {
    plan: { date: 'today', supplements: [{ name: 'Vitamin D3', slot: 'morning', dose: '1 capsule', micros: { vitd_mcg: 25 }, remove: false }], microTargets: { iron_mg: 8 }, foodNumbers: [{ name: 'Dal rice', grams: 300, kcal: 450, protein: 15, carbs: 75, fat: 9, micros: { iron_mg: 3 } }] },
    looks: [{ what: 'micros' }, { what: 'micros', date: 'yesterday' }, { what: 'micros', query: 'missing' }],
  },
};
