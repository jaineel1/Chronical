/** What Claude can do with trackers: fields on the tools, look kinds, context and rules. See console/partTypes.ts. */
import { profileRepo } from '@/data/repo';
import { TRACKER_NAME_CHARS, TRACKER_NOTE_CHARS, TRACKER_UNIT_CHARS, trackerRepo } from '@/data/trackerRepo';
import { AREA_IDS, type AreaId, type Tracker } from '@/data/types';
import type { AssistantPart, PartRun } from '@/features/console/partTypes';
import { boolOf, dayKeyOf, given, list, obj, ranged, str, type Raw } from '@/features/console/raw';
import { addDays } from '@/lib/dates';
import { dayLabel, dayName, fmtNum, paceText, trendText, withUnit } from './lib/format';
import { BUILTINS, builtinFor, findByName, loadSummaries, summarize, virtualTracker, type TrackerSummary } from './lib/load';
import { monthTotal, weeks } from './lib/series';

/** Items one call may carry. */
export const TRACK_MAX = 12;
/** Lines in the prompt's block. */
export const CONTEXT_MAX = 12;
const LIMIT = 1e9;

/**
 * A number from what Claude sent: undefined when not given, null when given but not a finite number
 * within ±1e9. "12,000" and "1,20,000" are thousands, not decimals.
 */
export function valueOf(v: unknown): number | undefined | null {
  if (!given(v)) return undefined;
  let x: unknown = v;
  if (typeof v === 'string') {
    const s = v.trim().replace(/[\s_]/g, '');
    x = /^-?\d{1,3}(,\d{2,3})*,\d{3}(\.\d+)?$/.test(s) ? s.replace(/,/g, '') : s;
  }
  const n = ranged(x, -LIMIT, LIMIT);
  return n === undefined ? null : Math.round(n * 1e4) / 1e4;
}

function betterOf(v: unknown): Tracker['better'] | null | undefined {
  if (!given(v)) return undefined;
  const s = String(v).trim().toLowerCase();
  if (['up', 'higher', 'more', 'increase'].includes(s)) return 'up';
  if (['down', 'lower', 'less', 'decrease'].includes(s)) return 'down';
  if (['none', 'either', 'neither'].includes(s)) return null;
  return undefined;
}

const isNone = (v: unknown) => typeof v === 'string' && ['none', 'clear', 'no'].includes(v.trim().toLowerCase());

type Settings = Partial<Pick<Tracker, 'unit' | 'area' | 'better' | 'target' | 'targetDate' | 'sum' | 'targetFrom'>>;

/** The settings an item carries, read and checked; a bad one is a problem and is left out. */
function readSettings(e: Raw, name: string, run: PartRun): Settings {
  const out: Settings = {};
  if (given(e.target)) {
    if (isNone(e.target)) out.target = undefined;
    else {
      const t = valueOf(e.target);
      if (t === null || t === undefined) run.problem(`target for ${name} has to be a number; ${String(e.target)} was not set.`);
      else out.target = t;
    }
  }
  if (given(e.by)) {
    if (isNone(e.by)) out.targetDate = undefined;
    else {
      const d = dayKeyOf(e.by, run.date);
      if (!d) run.problem(`by for ${name} is a date as YYYY-MM-DD; ${String(e.by)} was not set.`);
      else if (d < run.date) run.problem(`by for ${name} is ${dayName(d)}, which has passed; ask for a new date.`);
      else out.targetDate = d;
    }
  }
  if (given(e.better)) {
    const b = betterOf(e.better);
    if (b === undefined) run.problem(`better for ${name} is up or down; ${String(e.better)} was not set.`);
    else out.better = b ?? undefined;
  }
  if (given(e.sum)) {
    const s = boolOf(e.sum);
    if (s === undefined) run.problem(`sum for ${name} is true or false; ${String(e.sum)} was not set.`);
    else out.sum = s || undefined;
  }
  if (given(e.area)) {
    const a = str(e.area, 20)?.toLowerCase();
    if (a && (AREA_IDS as readonly string[]).includes(a)) out.area = a as AreaId;
    else run.problem(`area for ${name} is one of ${AREA_IDS.join(', ')}; ${String(e.area)} was not set.`);
  }
  const unit = str(e.unit, TRACKER_UNIT_CHARS);
  if (unit) out.unit = unit;
  return out;
}

/** What changed, in a few words: "target 68 kg by Mon 1 Mar, lower is better". */
function sayChanges(c: Settings, unit: string | undefined): string {
  const bits: string[] = [];
  if ('target' in c) bits.push(c.target === undefined ? 'no target' : `target ${withUnit(c.target, unit)}`);
  if ('targetDate' in c) bits.push(c.targetDate ? `by ${dayName(c.targetDate)}` : 'no date');
  if ('better' in c) bits.push(c.better === 'up' ? 'higher is better' : c.better === 'down' ? 'lower is better' : 'no better way');
  if ('sum' in c) bits.push(c.sum ? 'totals per week' : 'not added up');
  if ('area' in c && c.area) bits.push(`area ${c.area}`);
  if ('unit' in c && c.unit) bits.push(`unit ${c.unit}`);
  return bits.join(', ');
}

function sourceProblem(name: string, source: string): string {
  return `${name} is one of the day's numbers: log it with numbers ${source}; track keeps only its target and date.`;
}

async function trackItem(e: Raw, run: PartRun): Promise<void> {
  const name = str(e.name, TRACKER_NAME_CHARS);
  if (!name) {
    run.problem('Each track item needs a name; one was skipped.');
    return;
  }
  const value = valueOf(e.value);
  if (value === null) {
    run.problem(`The value for ${name} has to be a number within ±1e9; ${String(e.value)} was not kept.`);
    return;
  }
  let date = run.date;
  if (given(e.date)) {
    const d = dayKeyOf(e.date, run.date);
    if (!d) {
      run.problem(`date for ${name} is 'today', 'yesterday' or YYYY-MM-DD; ${String(e.date)} was not kept.`);
      return;
    }
    if (d > run.date) {
      run.problem(`${name}: a reading cannot be for a day ahead (${dayName(d)}); nothing was kept.`);
      return;
    }
    date = d;
  }
  const note = str(e.note, TRACKER_NOTE_CHARS);
  const replace = boolOf(e.replace) === true;
  const settings = readSettings(e, name, run);
  const hasSettings = Object.keys(settings).length > 0;
  if (value === undefined && !hasSettings) {
    if (!['target', 'by', 'better', 'sum', 'area'].some((k) => given(e[k]))) run.problem(`${name}: a track item needs a value or a setting; nothing was kept.`);
    return;
  }

  // Find the tracker: an active one, then an archived one (it comes back), then a built-in series.
  const active = await trackerRepo.list();
  let tracker: Tracker | undefined;
  let created = false;
  const m = findByName(active, (t) => t.name, name);
  if (m.kind === 'many') {
    run.problem(`"${name}" could be ${m.names.join(' or ')}; ask which, then use that exact name.`);
    return;
  }
  if (m.kind === 'one') tracker = m.item;
  if (!tracker) {
    const b = builtinFor(name);
    if (b) {
      tracker = active.find((t) => t.source === b.source);
      if (value !== undefined && !hasSettings) {
        run.problem(sourceProblem(b.name, b.source));
        return;
      }
      if (!tracker) {
        const made = await trackerRepo.ensureSource(b.source, { name: b.name, unit: b.unit, better: b.better, area: b.area });
        tracker = made.tracker;
        created = made.created;
        if (tracker.archivedAt) await trackerRepo.restore(tracker.id);
      }
    }
  }
  if (!tracker) {
    const archived = findByName(await trackerRepo.list({ archived: true }), (t) => t.name, name);
    if (archived.kind === 'one') {
      tracker = archived.item;
      await trackerRepo.restore(tracker.id);
    }
  }
  if (!tracker) {
    const made = await trackerRepo.ensure({ name, unit: settings.unit, area: settings.area, better: settings.better });
    tracker = made.tracker;
    created = made.created;
  }

  // Settings change the tracker (a new one's name and unit are already in).
  const changes: Settings = { ...settings };
  if (created) {
    if (changes.unit === tracker.unit) delete changes.unit;
    if (changes.area === tracker.area) delete changes.area;
    if (changes.better === tracker.better && 'better' in settings) delete changes.better;
  } else if (value !== undefined && changes.unit && tracker.unit && changes.unit !== tracker.unit) {
    // A unit given with a reading fills an empty unit; it never rewrites a set one.
    delete changes.unit;
  }
  if ('target' in changes) changes.targetFrom = changes.target === undefined ? undefined : run.date;
  const unit = changes.unit ?? tracker.unit;
  if (Object.keys(changes).length) {
    tracker = (await trackerRepo.update(tracker.id, changes)) ?? tracker;
    const said = sayChanges(changes, unit);
    if (said) run.keep(`${tracker.name}: ${said}`);
  }

  if (value === undefined) return;
  if (tracker.source) {
    run.problem(sourceProblem(tracker.name, tracker.source));
    return;
  }
  const when = date === run.date ? '' : ` (${dayName(date)})`;
  const fresh = created ? ' (new tracker)' : '';
  if (replace) {
    const latest = await trackerRepo.latestOn(tracker.id, date);
    if (latest) {
      await trackerRepo.updateEntry(latest.id, { value, ...(note ? { note } : {}) });
      run.keep(`${tracker.name} ${fmtNum(latest.value)} -> ${withUnit(value, unit)}${when}`);
      return;
    }
  }
  await trackerRepo.addEntry(tracker.id, { date, value, note });
  run.keep(`${tracker.name} ${withUnit(value, unit)}${note ? `, ${note}` : ''}${when}${fresh}`);
}

async function runTrack(input: Raw, run: PartRun): Promise<void> {
  if (!given(input.track)) return;
  const raw = Array.isArray(input.track) ? input.track : obj(input.track) ? [input.track] : [];
  const items = list(raw);
  if (!items.length) {
    run.problem('track is a list of items, each with a name; nothing was kept.');
    return;
  }
  if (items.length > TRACK_MAX) run.problem(`Only ${TRACK_MAX} track items a call; the last ${items.length - TRACK_MAX} were skipped.`);
  for (const e of items.slice(0, TRACK_MAX)) await trackItem(e, run);
}

/* ---------------------------------- reading ---------------------------------- */

async function moneyLeftOut(): Promise<boolean> {
  return (await profileRepo.get())?.settings.excludeMoney === true;
}

/** One line for a tracker: last value with its date, trend, best, target and pace. */
export function summaryLine(s: TrackerSummary, today: string): string {
  const t = s.tracker;
  const parts: string[] = [];
  if (t.sum) parts.push(`${withUnit(monthTotal(s.days, today), t.unit)} this month`);
  if (s.last) {
    const note = s.last.note ? ` (${s.last.note.slice(0, 40)})` : '';
    parts.push(`${t.sum ? 'last ' : ''}${withUnit(s.last.value, t.unit)} ${dayLabel(s.last.date, today)}${note}`);
  } else parts.push('no readings yet');
  if (s.days.length > 1 || t.sum) parts.push(trendText(s.trend, t.unit));
  if (s.best && s.days.length > 1) parts.push(`best ${fmtNum(s.best.value)}`);
  const p = paceText(s.pace, t.unit, today);
  if (p) parts.push(p);
  if (s.stalled) parts.push('no gain in 3 sessions');
  const from = t.source ? ' (from the day log)' : '';
  return `- ${t.name}${from}: ${parts.join('; ')}`;
}

async function lookTracker(input: Raw, at: { date: string }): Promise<string> {
  const today = at.date;
  const noMoney = await moneyLeftOut();
  const name = str(input.name, 80);
  if (!name) {
    const all = (await loadSummaries(today, { recentOnly: true })).filter((s) => !(noMoney && s.tracker.area === 'money'));
    if (!all.length) return 'No trackers yet. A number he gives goes in with log track.';
    return [`Trackers (${all.length}), most recently updated first:`, ...all.map((s) => summaryLine(s, today))].join('\n');
  }
  const active = await trackerRepo.list();
  let m = findByName(active, (t) => t.name, name);
  if (m.kind === 'none') m = findByName(await trackerRepo.list({ archived: true }), (t) => t.name, name);
  if (m.kind === 'many') throw new Error(`"${name}" could be ${m.names.join(' or ')}. Ask which.`);
  let tracker: Tracker | undefined = m.kind === 'one' ? m.item : undefined;
  if (!tracker) {
    const b = builtinFor(name);
    if (b) tracker = active.find((t) => t.source === b.source) ?? virtualTracker(b);
  }
  if (!tracker) {
    const names = active.map((t) => t.name);
    throw new Error(`No tracker called "${name}".${names.length ? ` Trackers: ${names.join(', ')}.` : ' There are no trackers yet.'}`);
  }
  if (noMoney && tracker.area === 'money') throw new Error(`${tracker.name} is about money, which this game leaves out.`);
  const readings = await trackerRepo.readings(tracker, { to: today });
  const s = summarize(tracker, readings, today);
  const t = s.tracker;
  const lines: string[] = [];
  const set = [t.unit ? `unit ${t.unit}` : 'no unit', t.better === 'up' ? 'higher is better' : t.better === 'down' ? 'lower is better' : 'no better way set', t.sum ? 'readings add up' : '', t.area ? `area ${t.area}` : '', t.archivedAt ? 'archived' : '', t.source ? `read from the day log (${t.source})` : '']
    .filter(Boolean)
    .join(', ');
  lines.push(`${t.name}: ${set}.`);
  lines.push(t.target !== undefined ? `Target ${withUnit(t.target, t.unit)}${t.targetDate ? ` by ${dayName(t.targetDate)}` : ', no date'}.` : 'No target.');
  if (!readings.length) {
    lines.push('No readings yet.');
    return lines.join('\n');
  }
  lines.push(`Last: ${withUnit(s.last!.value, t.unit)} ${dayLabel(s.last!.date, today)}${s.last!.note ? `, ${s.last!.note}` : ''}.`);
  if (s.best) lines.push(`Best${t.sum ? ' week' : ''}: ${withUnit(s.best.value, t.unit)} (${t.sum ? 'week of ' : ''}${dayName(s.best.date)}).`);
  lines.push(`Trend: ${trendText(s.trend, t.unit)}.`);
  const p = paceText(s.pace, t.unit, today);
  if (p) lines.push(`Pace: ${p}.`);
  if (t.sum) lines.push(`This month: ${withUnit(monthTotal(s.days, today), t.unit)}.`);
  if (s.stalled) lines.push('No gain in the last 3 sessions.');
  const wk = weeks(s.days, today, 12, { sum: t.sum })
    .reverse()
    .map((w) => `${dayName(w.start).slice(4)} ${w.value === undefined ? '-' : fmtNum(w.value)}`);
  lines.push(`Weekly ${t.sum ? 'totals' : 'averages'}, 12 weeks, newest first (week of): ${wk.join(', ')}.`);
  lines.push(`Readings, newest first (${Math.min(30, readings.length)} of ${readings.length}):`);
  for (const r of readings.slice(-30).reverse()) lines.push(`- ${dayName(r.date)}: ${fmtNum(r.value)}${r.note ? ` (${r.note})` : ''}`);
  return lines.join('\n');
}

async function context(at: { date: string }): Promise<string | undefined> {
  const noMoney = await moneyLeftOut();
  const all = (await loadSummaries(at.date, { recentOnly: true })).filter((s) => !(noMoney && s.tracker.area === 'money'));
  if (!all.length) return undefined;
  const shown = all.slice(0, CONTEXT_MAX);
  const lines = ['## Trackers', 'Most recently updated first. Reuse these exact names with log track.', ...shown.map((s) => summaryLine(s, at.date))];
  if (all.length > shown.length) lines.push(`- and ${all.length - shown.length} more: look tracker for the list.`);
  return lines.join('\n');
}

const RULES = `- Track any number he gives that is worth following and is not one of today's fixed numbers (weight, sleep, steps and the rest go in numbers). Reuse the tracker's exact name from "Trackers"; make a new one only for a new thing: one tracker per lift, per subject, per income stream he cares about.
- A lift goes in as the top weight with the sets in the note ("Bench 70, 6 6 5" is value 70, note "6 6 5"). Money goes in with who paid in the note, on a tracker with sum true.
- When a number clearly serves a goal and has no target, ask once for a target and a date. Do not nag.
- Guide from the numbers: say the last reading, the trend and the pace in numbers before giving advice. When the pace is behind, say what would close the gap. When a lift shows no gain in 3 sessions, say so and offer one change.
- Never invent a reading. Never read precision into a photo (no body-fat or skin scores).
- Weight is judged on the 7-day average, never on one day.`;

const TOOL_NOTES = `log: track [{name, value, unit, note, date, target, by, better, sum, area, replace}]: numbers worth following that are not the day's numbers (a lift, a run time, money earned, a mock score, hours on a subject), up to 12 items. name is the tracker's exact name from "Trackers"; a new name starts a new tracker. value is the number: the top weight of a lift with the sets in note, money with who paid in note. date is 'today' (the default), 'yesterday' or YYYY-MM-DD, never ahead. An item without value changes the tracker: target (a number), by (the target's date, YYYY-MM-DD), better (up or down), sum (true when readings add up, like money or hours), unit, area (a life area id); target or by 'none' clears it. target and by also work on ${BUILTINS.map((b) => b.name).join(', ')}, which keep reading the day's numbers. replace true replaces that day's last reading instead of adding one ("it was 72.4, not 74.2").
look tracker (name): one tracker's settings, last 30 readings, 12 weeks, best, trend and pace; without name, one line per tracker.`;

export const trackersPart: AssistantPart = {
  id: 'trackers',
  shelf: { label: 'Trackers', path: '/trackers' },
  fields: { log: { track: { type: 'array', items: { type: 'object' } } } },
  run: { log: runTrack },
  looks: { tracker: lookTracker },
  screens: { trackers: { path: '/trackers', label: 'Trackers' } },
  describe: { log: 'track keeps any other number he follows (a lift, money earned, a score) under a tracker name, with its target and date.' },
  toolNotes: TOOL_NOTES,
  rules: { title: 'Numbers that matter', body: RULES },
  context,
  examples: {
    setup: async () => {
      await trackerRepo.ensure({ name: 'Bench press', unit: 'kg', better: 'up' });
    },
    log: {
      track: [
        { name: 'Bench press', value: 70, unit: 'kg', note: '6 6 5', date: 'today', replace: true },
        { name: 'Weight', target: 68, by: addDays('2099-01-01', 59), better: 'down', sum: false, area: 'body' },
      ],
    },
    looks: [{ what: 'tracker' }, { what: 'tracker', name: 'Bench press' }],
  },
};
