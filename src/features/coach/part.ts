/**
 * The coach: daily checks (what is done, open or missed today and what was missed yesterday), blunt
 * mode, and screen time. Fields `log.checks` and `log.phoneUse`, look kind `checks`. See console/partTypes.ts.
 */
import { profileRepo } from '@/data/repo';
import type { AssistantPart, PartRun } from '@/features/console/partTypes';
import { boolOf, given, obj, type Raw } from '@/features/console/raw';
import { addDays } from '@/lib/dates';
import { CHECK_LABEL, namesOf, stateWords, type Check } from './checks';
import { phoneLines, runPhoneUse, TIPS_TITLE } from './phone';
import { readChecks, rolloverHour, setSupplement } from './read';
import { runSleep, sleepLine } from './sleepPart';

/** The longest the checks part of the block may be (the screen-time lines and blunt rule come after). */
export const CHECKS_CONTEXT_CHARS = 500;
/** Days `look checks` reads, today included. */
export const CHECKS_LOOK_DAYS = 8;

function clip(s: string, n: number): string {
  return s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`;
}

/** The rule that switches with `settings.blunt`. Pure, so it can be tested both ways. */
export function bluntRule(on: boolean): string {
  if (!on)
    return 'Blunt mode is off: name a missed check plainly and once, warm and with no name-calling.';
  return 'Blunt mode is on (he asked for it): when a check above is MISSED (not merely open) or a promise was broken, say so plainly in one short line, and he has asked to be called "bitch" for it ("Weight not logged, bitch. Step on the scale."). At most once per reply. It is about the skipped task, never about him: never about his body, his weight or food amounts, never on the Feelings screen, and never when he says he is struggling or low; there the Feelings rules win and the tone is kind.';
}

/** "Missed: weight, progress photo. Open: food logged (by 15:00), night supplements (tonight). Done: sleep 7 h." */
export function checksLine(checks: readonly Check[]): string {
  const missed = checks.filter((c) => c.state === 'missed');
  const open = checks.filter((c) => c.state === 'open');
  const done = checks.filter((c) => c.state === 'done');
  const parts: string[] = [];
  if (missed.length) parts.push(`Missed: ${namesOf(missed)}.`);
  if (open.length) parts.push(`Open: ${open.map((c) => `${c.label.toLowerCase()} (${stateWords(c).toLowerCase()})`).join(', ')}.`);
  if (done.length) parts.push(`Done: ${done.map((c) => (c.value ? `${c.label.toLowerCase()} ${c.value}` : c.label.toLowerCase())).join(', ')}.`);
  return parts.join(' ');
}

function hhmm(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export async function coachContext(at: { date: string; now: Date }): Promise<string | undefined> {
  const profile = await profileRepo.get();
  if (!profile) return undefined;
  const hour = profile.settings.rolloverHour;
  const [today, yesterday, phone, sleep] = await Promise.all([readChecks(at.date, at.now, hour), readChecks(addDays(at.date, -1), at.now, hour), phoneLines(at.date), sleepLine(at.date)]);
  const yMissed = yesterday.filter((c) => c.state === 'missed');
  const checks = [`Today, ${hhmm(at.now)}: ${checksLine(today)}`, yMissed.length ? `Yesterday missed: ${namesOf(yMissed)}.` : 'Yesterday: nothing missed.'].join('\n');
  return ['## Daily checks', clip(checks, CHECKS_CONTEXT_CHARS), ...(sleep ? [sleep] : []), ...phone, bluntRule(profile.settings.blunt === true)].join('\n');
}

async function lookChecks(_input: Raw, at: { date: string }): Promise<string> {
  const now = new Date();
  const hour = await rolloverHour();
  const lines: string[] = [];
  for (let i = 0; i < CHECKS_LOOK_DAYS; i++) {
    const d = addDays(at.date, -i);
    const line = checksLine(await readChecks(d, now, hour));
    lines.push(`- ${i === 0 ? 'Today' : i === 1 ? 'Yesterday' : d}: ${line}`);
  }
  return [`Daily checks, newest first (${Object.values(CHECK_LABEL).join(', ')}).`, ...lines].join('\n');
}

async function runChecks(input: Raw, run: PartRun): Promise<void> {
  if (!given(input.checks)) return;
  const c = obj(input.checks);
  if (!c) {
    run.problem('checks is an object with suppAm and suppPm (true or false); nothing was kept.');
    return;
  }
  let any = false;
  for (const [key, slot, label] of [['suppAm', 'am', 'Morning supplements'], ['suppPm', 'pm', 'Night supplements']] as const) {
    if (!given(c[key])) continue;
    any = true;
    const v = boolOf(c[key]);
    if (v === undefined) {
      run.problem(`${key} is true or false; ${String(c[key])} was not kept.`);
      continue;
    }
    await setSupplement(run.date, slot, v);
    run.keep(v ? `${label} taken` : `${label} not taken`);
  }
  if (!any) run.problem('checks needs suppAm or suppPm; nothing was kept.');
}

async function runLog(input: Raw, run: PartRun): Promise<void> {
  await runChecks(input, run);
  await runSleep(input, run);
  await runPhoneUse(input, run);
}

const RULES = `- "Daily checks" lists what he asked to be held to every day. After answering his line, ask for ONE open or missed check (most overdue first) in one short question; never a list, never when he is talking about how he feels. Never invent a value: a check is done only when he gives it.
- A Screen Time screenshot or usage he says: file it with phoneUse for the day it shows (total, Instagram and any social app on it, pickups if visible), then give ONE tip chosen from the data (the largest app, the time of day, pickups), not a list. Tips that work are on the notebook page "${TIPS_TITLE}"; add what works for him there.
- A day that passed is filled in, not lost. What he tells you about yesterday (or an earlier day) goes into that day with log and its day: checks, bed and wake, numbers, meals, routines. When "Yesterday missed" names something, ask for it once, in your first answer of the day, in one short question.
- Blunt mode is set by him; follow the line at the end of "Daily checks".`;

const TOOL_NOTES = `log: checks {suppAm, suppPm}: true when he says he took his morning or night supplements, false undoes it. phoneUse {date, totalMin, apps [{name, min}], pickups}: from a Screen Time screenshot or his words, all in minutes; date is 'today' (the default), 'yesterday' or YYYY-MM-DD within 7 days; one reading a day per app, so a second screenshot of a day replaces it.
bed and wake: clock times of the night he slept ("23:30", "1am", "7"), the night that ended this morning; a bed time said alone from 18:00 on is tonight's. With both, sleep hours fill in unless he gave a number.
look checks: the daily checks for today and the last 7 days, each done, open or missed.`;

export const coachPart: AssistantPart = {
  id: 'coach',
  shelf: { label: 'Daily checks' },
  fields: {
    log: {
      checks: { type: 'object', properties: { suppAm: { type: 'boolean' }, suppPm: { type: 'boolean' } } },
      bed: { type: 'string' },
      wake: { type: 'string' },
      phoneUse: { type: 'object', properties: { date: { type: 'string' }, totalMin: { type: 'integer' }, apps: { type: 'array', items: { type: 'object' } }, pickups: { type: 'integer' } } },
    },
  },
  run: { log: runLog },
  looks: { checks: lookChecks },
  describe: { log: 'checks ticks supplements; bed and wake are sleep times; phoneUse files Screen Time (total and per app).' },
  toolNotes: TOOL_NOTES,
  rules: { title: 'Daily checks and screen time', body: RULES },
  context: coachContext,
  examples: {
    log: { checks: { suppAm: true, suppPm: false }, bed: '23:30', wake: '7am', phoneUse: { date: 'yesterday', totalMin: 312, apps: [{ name: 'Instagram', min: 104 }], pickups: 88 } },
    looks: [{ what: 'checks' }],
  },
};
