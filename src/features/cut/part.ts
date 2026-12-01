/**
 * The cut for Claude: `log.cutTarget` sets or clears the target, look kind `cut` reads the numbers, `show cut`
 * opens /cut, and the context block gives target, weekly average, pace and days left. See console/partTypes.ts.
 */
import type { AssistantPart, PartRun } from '@/features/console/partTypes';
import { boolOf, dayKeyOf, given, obj, ranged, type Raw } from '@/features/console/raw';
import { cutContextText, cutSummary, fmtKg, paceWords, signedKg, TIGHT_LINE, type CutTarget } from './cut';
import { KG_MAX, KG_MIN, readTarget, readWeights, setTarget, targetProblem } from './write';

export async function cutContext(at: { date: string }): Promise<string | undefined> {
  const [weights, target] = await Promise.all([readWeights(at.date), readTarget()]);
  return cutContextText(cutSummary(weights, target, at.date), target);
}

async function lookCut(_input: Raw, at: { date: string }): Promise<string> {
  const [weights, target] = await Promise.all([readWeights(at.date), readTarget()]);
  const s = cutSummary(weights, target, at.date);
  const lines: string[] = [];
  lines.push(target?.targetKg !== undefined ? `Target: ${fmtKg(target.targetKg)} kg${target.byDate ? ` by ${target.byDate} (${s.daysLeft} days left)` : ', no date'}.` : 'No target set.');
  if (target?.startKg !== undefined) lines.push(`Start: ${fmtKg(target.startKg)} kg on ${target.startDate ?? 'an unknown day'}.`);
  lines.push(s.thisWeek !== undefined ? `Last 7 days: ${fmtKg(s.thisWeek)} kg (${s.thisWeekN} weigh-ins).` : 'Last 7 days: no weigh-in.');
  if (s.lastWeek !== undefined) lines.push(`7 days before: ${fmtKg(s.lastWeek)} kg (${s.lastWeekN}).${s.change !== undefined ? ` Change ${signedKg(s.change)} kg.` : ''}`);
  if (s.paceSoFar !== undefined) lines.push(`Pace over 28 days: ${paceWords(s.paceSoFar)}.`);
  if (s.paceSinceStart !== undefined) lines.push(`Pace since start: ${paceWords(s.paceSinceStart)}.`);
  if (s.paceNeeded !== undefined) lines.push(`Pace needed: ${paceWords(s.paceNeeded)}.${s.tight ? ` ${TIGHT_LINE}` : ''}`);
  if (s.trend.length) lines.push(`Weights, 28 days: ${s.trend.map((w) => `${w.date.slice(5)} ${fmtKg(w.kg)}`).join(', ')}.`);
  return lines.join('\n');
}

async function runCut(input: Raw, run: PartRun): Promise<void> {
  if (!given(input.cutTarget)) return;
  const c = obj(input.cutTarget);
  if (!c) {
    run.problem('cutTarget is an object with kg, by, start, since or clear; nothing was kept.');
    return;
  }
  if (boolOf(c.clear) === true) {
    await setTarget('clear', run.date);
    run.keep('Cut target cleared');
    return;
  }
  const change: CutTarget = {};
  const bad: string[] = [];
  // The schema's names (kg, by, start, since), and the stored names as aliases.
  for (const [k, word, alias] of [['targetKg', 'kg', 'targetKg'], ['startKg', 'start', 'startKg']] as const) {
    const raw = given(c[word]) ? c[word] : c[alias];
    if (!given(raw)) continue;
    const v = ranged(raw, KG_MIN, KG_MAX);
    if (v === undefined) bad.push(`${word} is kg from ${KG_MIN} to ${KG_MAX}`);
    else change[k] = Math.round(v * 10) / 10;
  }
  for (const [k, word, alias] of [['byDate', 'by', 'byDate'], ['startDate', 'since', 'startDate']] as const) {
    const raw = given(c[word]) ? c[word] : c[alias];
    if (!given(raw)) continue;
    const v = dayKeyOf(raw, run.date);
    if (v === undefined) bad.push(`${word} is YYYY-MM-DD`);
    else change[k] = v;
  }
  if (bad.length || !Object.keys(change).length) {
    run.problem(bad.length ? `${bad.join('; ')}; the cut target was not changed.` : 'cutTarget needs kg, by, start or since; nothing was kept.');
    return;
  }
  const problem = targetProblem(change, run.date);
  if (problem) {
    run.problem(`${problem} The cut target was not changed.`);
    return;
  }
  const t = await setTarget(change, run.date);
  run.keep(`Cut target ${t?.targetKg !== undefined ? `${fmtKg(t.targetKg)} kg` : 'set'}${t?.byDate ? ` by ${t.byDate}` : ''}`);
}

const TOOL_NOTES = `log: cutTarget {kg, by, start, since, clear}: the weight in kg he is cutting to and the date by which (YYYY-MM-DD), as he says it; start and since are his starting weight and its day (default: his latest weigh-in); clear true removes it.
look cut: weekly averages, the 28-day weights, the pace so far and the pace needed. show cut opens the Cut screen.`;

const RULES = `- "Cut" gives his target, 7-day average and pace in kg a week. Talk about it in numbers and pace only: never judge his body or his weight, and no diet advice he did not ask for.
- When the pace needed is above 1% of body weight a week, say once that the date is tight, as a number, and leave the choice to him.`;

export const cutPart: AssistantPart = {
  id: 'cut',
  shelf: { label: 'Cut', path: '/cut' },
  fields: { log: { cutTarget: { type: 'object' } } },
  run: { log: runCut },
  looks: { cut: lookCut },
  screens: { cut: { path: '/cut', label: 'Cut' } },
  describe: { log: 'cutTarget sets his cut target weight and date.' },
  toolNotes: TOOL_NOTES,
  rules: { title: 'The cut', body: RULES },
  context: cutContext,
  examples: {
    log: { cutTarget: { kg: 70, by: '2027-03-01' } },
    looks: [{ what: 'cut' }],
  },
};
