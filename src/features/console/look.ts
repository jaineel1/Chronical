/**
 * `look`: the console's read-only window into the game, so Claude can dig instead of guessing. Every
 * answer is compact plain text, capped at LOOK_CAP characters, with money figures stripped when the
 * player asked for that.
 */
import { db } from '@/data/db';
import { SUBSTATS, PILLAR_LABEL, type DayLog, type Goal, type Person, type Routine, type RoutineLog } from '@/data/types';
import { contactDayKey, daysQuiet } from '@/features/editors/lib/people';
import { daysText } from '@/features/editors/lib/routines';
import { DEFAULT_ROLLOVER_HOUR, addDays, daysBetween, formatLongDate, weekdayOf } from '@/lib/dates';
import { AREAS, areaById, areaFacts, areaOf, areaOfName, coverage, notNow } from '@/lib/game/areas';
import { isScheduled } from '@/lib/game/daily';
import { countsOn, logSpans } from '@/lib/game/potential';
import { streakFromLogs } from '@/lib/game/streaks';
import { compressDayLog, formatScreen, shortRoutineName } from '@/lib/prompt/dayLog';
import { stripMoney } from '@/lib/prompt/shared';
import { TALK_NOTE_TITLE, parseTalk } from '@/lib/prompt/talk';
import { pageRepo } from '@/data/pageRepo';
import { isStage, stateText, stagesOf } from '@/features/programs/stages';
import { goalLinesText } from '@/features/goals/text';
import { matchName } from './match';
import { partLook, partLookKinds } from './parts';

export const LOOK_CAP = 6000;
export const LOOK_MAX_RANGE = 31;
export const SEARCH_HITS = 20;

type Raw = Record<string, unknown>;

function str(v: unknown, max = 200): string | undefined {
  if (typeof v !== 'string' && typeof v !== 'number') return undefined;
  const s = String(v).trim().replace(/\s+/g, ' ');
  return s ? s.slice(0, max) : undefined;
}

function oneLine(text: string, max: number): string {
  const s = text.replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** 'today', 'yesterday', 'tomorrow' or a real 'YYYY-MM-DD'. */
function dayOf(v: unknown, today: string): string | undefined {
  const s = str(v, 10)?.toLowerCase();
  if (!s || s === 'today') return s ? today : undefined;
  if (s === 'yesterday') return addDays(today, -1);
  if (s === 'tomorrow') return addDays(today, 1);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined;
  const d = new Date(`${s}T12:00:00`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? undefined : s;
}

function cap(text: string, excludeMoney: boolean): string {
  const body = excludeMoney ? stripMoney(text) : text;
  if (body.length <= LOOK_CAP) return body.trim();
  return `${body.slice(0, LOOK_CAP - 80).trimEnd()}\n[Cut at ${LOOK_CAP.toLocaleString('en-IN')} characters: ask for a narrower range or a search.]`;
}

function n1(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function notFound(what: string, name: string, names: string[]): Error {
  const some = names.slice(0, 30).join(', ');
  return new Error(`No ${what} called "${name}".${some ? ` There are: ${some}.` : ''}`);
}

function many(name: string, names: string[]): Error {
  return new Error(`"${name}" could be ${names.join(' or ')}: say which.`);
}

/* ------------------------------------------------------------------ */
/* Routines on a day                                                   */
/* ------------------------------------------------------------------ */

interface RoutineWorld {
  routines: Routine[];
  logs: RoutineLog[];
  spans: Map<string, { first: string; last: string }>;
  rollover: number;
}

async function routineWorld(rollover: number): Promise<RoutineWorld> {
  const [routines, logs] = await Promise.all([db.routines.toArray(), db.routineLogs.toArray()]);
  return { routines, logs, spans: logSpans(logs), rollover };
}

interface DayRoutines {
  done: string[];
  missed: string[];
  shielded: string[];
  extra: string[];
  /** Today only: due and not done yet. */
  open: string[];
}

/** Routine names, short ("Run, 8 km at 5:52" is "Run") so they can sit in a comma list. */
function routinesOn(w: RoutineWorld, date: string, today: string): DayRoutines {
  const weekday = weekdayOf(date);
  const logs = new Map(w.logs.filter((l) => l.date === date).map((l) => [l.routineId, l]));
  const out: DayRoutines = { done: [], missed: [], shielded: [], extra: [], open: [] };
  for (const r of w.routines) {
    const span = w.spans.get(r.id);
    if (!countsOn(r, date, w.rollover, span?.first, span?.last)) continue;
    const log = logs.get(r.id);
    const due = isScheduled(r, weekday);
    const name = shortRoutineName(r.name);
    if (log?.done) (due ? out.done : out.extra).push(name);
    else if (due) (log?.shielded ? out.shielded : date >= today ? out.open : out.missed).push(name);
  }
  return out;
}

function routinesLine(r: DayRoutines): string {
  const parts = [`done ${r.done.join(', ') || 'none'}`];
  if (r.open.length) parts.push(`still open ${r.open.join(', ')}`);
  if (r.missed.length || !r.open.length) parts.push(`missed ${r.missed.join(', ') || 'none'}`);
  if (r.shielded.length) parts.push(`shielded ${r.shielded.join(', ')}`);
  if (r.extra.length) parts.push(`extra ${r.extra.join(', ')}`);
  return `Routines: ${parts.join('; ')}`;
}

/* ------------------------------------------------------------------ */
/* day, days                                                           */
/* ------------------------------------------------------------------ */

const NUMBERS: [keyof DayLog, string, (v: number) => string][] = [
  ['weightKg', 'weight', (v) => `${n1(v)} kg`],
  ['sleepHours', 'sleep', (v) => `${n1(v)} h`],
  ['mood', 'mood', (v) => `${v} of 5`],
  ['energy', 'energy', (v) => `${v} of 5`],
  ['stress', 'stress', (v) => `${v} of 5`],
  ['screenMin', 'screen', (v) => formatScreen(v)],
  ['waterL', 'water', (v) => `${n1(v)} L`],
  ['steps', 'steps', (v) => v.toLocaleString('en-IN')],
  ['workoutMin', 'workout', (v) => `${v} min`],
  ['deepWorkHours', 'deep work', (v) => `${n1(v)} h`],
  ['caffeineCups', 'caffeine', (v) => `${n1(v)} cups`],
  ['alcoholDrinks', 'alcohol', (v) => `${n1(v)} drinks`],
  ['urgesResisted', 'urges resisted', (v) => String(v)],
  ['scrollSessions', 'scroll sessions', (v) => String(v)],
];

async function lookDay(date: string, today: string, rollover: number): Promise<string> {
  const [log, notes, meals, foods, world] = await Promise.all([
    db.dayLogs.where('date').equals(date).first(),
    db.notes.where('date').equals(date).sortBy('at'),
    db.meals.where('date').equals(date).toArray(),
    db.foods.toArray(),
    routineWorld(rollover),
  ]);
  const lines = [`# ${formatLongDate(date)} (${date})`];
  if (!log && !notes.length && !meals.length) {
    lines.push('Nothing was logged that day.');
    return lines.join('\n');
  }
  if (log) {
    const nums = NUMBERS.filter(([k]) => typeof log[k] === 'number' && (k !== 'urgesResisted' && k !== 'scrollSessions' ? true : (log[k] as number) > 0)).map(
      ([k, label, say]) => `${label} ${say(log[k] as number)}`,
    );
    if (log.workoutType) nums.push(`workout type ${log.workoutType}`);
    if (log.phoneFreeEvening !== undefined) nums.push(log.phoneFreeEvening ? 'phone-free evening' : 'not a phone-free evening');
    lines.push(`Numbers: ${nums.length ? nums.join(' · ') : 'none'}`);
    for (const [label, v] of [
      ['Felt', log.feltLine],
      ['Win', log.topWin],
      ['Grateful for', log.gratitude],
      ['Lesson applied', log.lessonApplied],
    ] as const) {
      if (v?.trim()) lines.push(`${label}: ${v.trim()}`);
    }
  }
  lines.push(routinesLine(routinesOn(world, date, today)));
  if (meals.length) {
    const byId = new Map(foods.map((f) => [f.id, f.name]));
    lines.push(`Meals: ${meals.map((m) => `${m.slot} ${byId.get(m.foodId) ?? 'something'}${m.count ? ` x${m.count}` : ''}${m.nutrition?.kcal !== undefined ? ` (${Math.round(m.nutrition.kcal)} kcal)` : ''}`).join('; ')}`);
  }
  if (log?.plan?.length) lines.push(`Plan: ${log.plan.map((b) => `${b.start}-${b.end} ${b.text}${b.done ? ' (done)' : ''}`).join(' · ')}`);
  const promises = log?.quests.filter((q) => q.by === 'talk') ?? [];
  if (promises.length) lines.push(`Promises due that day: ${promises.map((q) => `[${q.done ? 'x' : ' '}] ${q.text}`).join(' · ')}`);
  const letterQuests = log?.quests.filter((q) => q.by !== 'talk') ?? [];
  if (letterQuests.length) lines.push(`Quests that night's letter set: ${letterQuests.map((q) => `[${q.done ? 'x' : ' '}] ${q.text}`).join(' · ')}`);
  for (const n of notes) {
    if (n.text.startsWith(TALK_NOTE_TITLE)) {
      const turns = parseTalk(n.text);
      lines.push(`Talk (${turns.length} turns, last ones):`);
      for (const t of turns.slice(-8)) lines.push(`  ${t.who === 'you' ? 'Player' : 'Claude'}: ${oneLine(t.text, 300)}`);
    } else {
      lines.push(`Note (${n.kind}): ${oneLine(n.text, 600)}`);
    }
  }
  if (log?.briefMd) lines.push(`Letter: ${oneLine(log.briefMd, 900)}`);
  if (log?.warnings.length) lines.push(`Warnings: ${log.warnings.join(' · ')}`);
  if (log?.insights.length) lines.push(`Insights: ${log.insights.join(' · ')}`);
  if (log?.lessonMd) lines.push(`Lesson: ${oneLine(log.lessonMd, 200)}`);
  return lines.join('\n');
}

async function lookDays(from: string, to: string, today: string, rollover: number): Promise<string> {
  let start = from;
  let note = '';
  if (daysBetween(from, to) >= LOOK_MAX_RANGE) {
    start = addDays(to, -(LOOK_MAX_RANGE - 1));
    note = ` (only the last ${LOOK_MAX_RANGE} days of the range)`;
  }
  const [logs, world] = await Promise.all([db.dayLogs.where('date').between(start, to, true, true).toArray(), routineWorld(rollover)]);
  const byDate = new Map(logs.map((l) => [l.date, l]));
  const lines = [`# ${formatLongDate(start)} to ${formatLongDate(to)}${note}, oldest first`];
  for (let d = start; d <= to; d = addDays(d, 1)) {
    const r = routinesOn(world, d, today);
    const log = byDate.get(d);
    if (!log && !r.done.length && !r.missed.length && !r.open.length) {
      lines.push(`${d} · nothing logged`);
      continue;
    }
    const due = r.done.length + r.missed.length + r.shielded.length + r.open.length;
    const line = compressDayLog(log ?? { date: d }, [...r.done, ...r.extra], r.missed, []);
    lines.push(`${line}${due ? ` · routines ${r.done.length} of ${due}${r.open.length ? ` (${r.open.length} still open today)` : ''}` : ''}`);
  }
  return lines.join('\n');
}

/* ------------------------------------------------------------------ */
/* person, goal, routine                                               */
/* ------------------------------------------------------------------ */

async function webFacts(refId: string, label: string): Promise<string[]> {
  const node = (await db.webNodes.filter((n) => n.refId === refId).first()) ?? (await db.webNodes.filter((n) => n.label.toLowerCase() === label.toLowerCase()).first());
  if (!node) return [];
  const out: string[] = [];
  if (node.summaryMd.trim()) out.push(`Mind web: ${oneLine(node.summaryMd, 500)}`);
  for (const f of node.facts.slice(-6)) out.push(`- ${f.date}: ${oneLine(f.text, 200)}`);
  return out;
}

async function lookPerson(name: string, today: string): Promise<string> {
  const people = await db.people.toArray();
  const m = matchName(people, (p) => p.name, name);
  if (m.kind === 'none') throw notFound('person', name, people.map((p) => p.name).sort());
  if (m.kind === 'many') throw many(name, m.names);
  const p: Person = m.item;
  const quiet = daysQuiet(p, today);
  const contacts = (await db.contacts.where('personId').equals(p.id).toArray()).sort((a, b) => b.date.localeCompare(a.date));
  const lines = [
    `# ${p.name}`,
    `Circle ${p.circle} · closeness ${p.closeness} of 5 · in touch every ${p.contactEveryDays} days${p.wantCloser ? ' · wants to be closer' : ''}`,
    `Last contact: ${contactDayKey(p.lastContact) ?? 'never logged'}${quiet !== null ? ` (${quiet} ${quiet === 1 ? 'day' : 'days'} ago${quiet > p.contactEveryDays ? `, ${quiet - p.contactEveryDays} past due` : ''})` : ''}`,
  ];
  if (p.notes?.trim()) lines.push(`Notes: ${oneLine(p.notes, 600)}`);
  if (contacts.length) {
    lines.push(`Contacts (${contacts.length}, newest first):`);
    for (const c of contacts.slice(0, 12)) lines.push(`- ${c.date} ${c.kind}${c.note ? `: ${oneLine(c.note, 160)}` : ''}`);
  }
  lines.push(...(await webFacts(p.id, p.name)));
  return lines.join('\n');
}

async function lookGoal(name: string, today: string): Promise<string> {
  const goals = await db.goals.toArray();
  // Active goals first: a paused or finished one only when no active goal matches.
  const active = goals.filter((g) => g.status === 'active');
  // The prompt shows goal ids, so an id is as good as a title.
  const byId = goals.find((g) => g.id === name);
  let m = byId ? ({ kind: 'one', item: byId } as const) : matchName(active, (g) => g.title, name);
  if (m.kind === 'none') m = matchName(goals, (g) => g.title, name);
  if (m.kind === 'none') throw notFound('goal', name, goals.map((g) => `${g.title}${g.status === 'active' ? '' : ` (${g.status})`}`));
  if (m.kind === 'many') throw many(name, m.names);
  const g: Goal = m.item;
  const [milestones, routines] = await Promise.all([
    db.milestones.where('goalId').equals(g.id).sortBy('createdAt'),
    db.routines.filter((r) => r.goalId === g.id).toArray(),
  ]);
  const left = g.targetDate ? daysBetween(today, g.targetDate) : undefined;
  const lines = [
    `# ${g.title} (${PILLAR_LABEL[g.pillar]}, ${g.status === 'active' ? 'active' : g.status === 'done' ? 'done' : 'parked: history, not current'})`,
    `Target: ${g.targetDate ? `${formatLongDate(g.targetDate)} (${left! >= 0 ? `${left} days left` : `${-left!} days past`})` : 'no date'}`,
  ];
  if (g.why.trim()) lines.push(`Why: ${g.why.trim()}`);
  if (g.page) lines.push(`Method: the notebook page "${g.page}"${(await pageRepo.byTitle(g.page)) ? '' : ' (no page by that title yet)'}`);
  if (g.tracker) lines.push(`Measured by: ${g.tracker}`);
  const stages = stagesOf(milestones);
  if (stages.length) {
    lines.push(`Program, ${stages.length} stage${stages.length === 1 ? '' : 's'}:`);
    for (const [i, st] of stages.entries()) {
      const progress = typeof st.current === 'number' && typeof st.target === 'number' ? `; ${n1(st.current)} of ${n1(st.target)}${st.unit ? ` ${st.unit}` : ''}` : '';
      lines.push(`${i + 1}. [${st.doneAt ? 'x' : ' '}] ${st.title}, ${st.from} to ${st.dueDate ?? '(no end)'}: ${stateText(st, today)}${st.focus ? `. Focus: ${st.focus}` : ''}${progress}`);
    }
  }
  const plain = milestones.filter((ms) => !isStage(ms));
  if (plain.length) {
    lines.push('Milestones:');
    for (const ms of plain) {
      const progress = typeof ms.current === 'number' && typeof ms.target === 'number' ? ` ${n1(ms.current)} of ${n1(ms.target)}${ms.unit ? ` ${ms.unit}` : ''}` : '';
      const due = ms.dueDate ? ` due ${ms.dueDate}` : '';
      lines.push(`- [${ms.doneAt ? 'x' : ' '}] ${ms.title}${progress}${due}`);
    }
  } else if (!stages.length) {
    lines.push('No milestones yet.');
  }
  if (routines.length) lines.push(`Routines for it: ${routines.map((r) => `${r.name}${r.archived ? ' (archived)' : ''}`).join(', ')}`);
  lines.push(...(await webFacts(g.id, g.title)));
  const settled = await goalLinesText(g);
  if (settled) lines.push(settled);
  return lines.join('\n');
}

async function lookRoutine(name: string, today: string, rollover: number): Promise<string> {
  const world = await routineWorld(rollover);
  const live = world.routines.filter((r) => !r.archived);
  const byId = world.routines.find((r) => r.id === name);
  let m = byId ? ({ kind: 'one', item: byId } as const) : matchName(live, (r) => r.name, name);
  if (m.kind === 'none') m = matchName(world.routines, (r) => r.name, name);
  if (m.kind === 'none') throw notFound('routine', name, world.routines.map((r) => `${r.name}${r.archived ? ' (archived)' : ''}`));
  if (m.kind === 'many') throw many(name, m.names);
  const r = m.item;
  const own = world.logs.filter((l) => l.routineId === r.id);
  const byDate = new Map(own.map((l) => [l.date, l]));
  const span = world.spans.get(r.id);
  let marks = '';
  let due = 0;
  let done = 0;
  const missed: string[] = [];
  const from = addDays(today, -29);
  for (let d = from; d <= today; d = addDays(d, 1)) {
    const l = byDate.get(d);
    if (!countsOn(r, d, rollover, span?.first, span?.last)) marks += ' ';
    else if (!isScheduled(r, weekdayOf(d))) marks += l?.done ? '+' : '-';
    else if (l?.done) {
      marks += 'D';
      due++;
      done++;
    } else if (l?.shielded) {
      marks += 's';
      due++;
    } else if (d === today) marks += '?';
    else {
      marks += 'm';
      due++;
      missed.push(d);
    }
  }
  const sub = SUBSTATS[r.pillar].includes(r.subStat) ? r.subStat : SUBSTATS[r.pillar][0];
  const lines = [
    `# ${r.name}${r.archived ? ` (archived${r.archivedAt ? ` ${r.archivedAt.slice(0, 10)}` : ''}: history, not current)` : ''}`,
    `${PILLAR_LABEL[r.pillar]}/${sub} · weight ${r.weight} · ${daysText(r.days)}${r.window ? ` · ${r.window}` : ''} · streak ${streakFromLogs(r, own, today, { todayPending: true })}`,
  ];
  if (r.upside) lines.push(`Upside: ${r.upside}`);
  if (r.cost) lines.push(`Cost: ${r.cost}`);
  lines.push(
    `Last 30 days, ${from} to ${today}, oldest first (D done, m missed, s shielded, - not due, + done on a day off, ? today, blank not in the game yet):`,
    marks,
    `Done ${done} of ${due} due${due ? ` (${Math.round((done / due) * 100)}%)` : ''}.${missed.length ? ` Missed: ${missed.slice(-10).join(', ')}.` : ''}`,
  );
  const missedDays = missed.map((d) => weekdayOf(d));
  if (missed.length >= 3) {
    const counts = new Map<number, number>();
    for (const w of missedDays) counts.set(w, (counts.get(w) ?? 0) + 1);
    const [worst, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]!;
    if (n >= 2) lines.push(`Most misses on ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][worst]} (${n}).`);
  }
  return lines.join('\n');
}

/* ------------------------------------------------------------------ */
/* search, origin                                                      */
/* ------------------------------------------------------------------ */

interface Hit {
  date: string;
  where: string;
  text: string;
}

function snippet(text: string, q: string): string | undefined {
  const flat = text.replace(/\s+/g, ' ');
  const i = flat.toLowerCase().indexOf(q);
  if (i < 0) return undefined;
  const from = Math.max(0, i - 70);
  const to = Math.min(flat.length, i + q.length + 90);
  return `${from > 0 ? '…' : ''}${flat.slice(from, to).trim()}${to < flat.length ? '…' : ''}`;
}

async function lookSearch(query: string): Promise<string> {
  const q = query.toLowerCase();
  if (q.length < 2) throw new Error('Search for at least two letters.');
  const [notes, logs, nodes, people] = await Promise.all([db.notes.toArray(), db.dayLogs.toArray(), db.webNodes.toArray(), db.people.toArray()]);
  const hits: Hit[] = [];
  const add = (date: string, where: string, text: string | undefined) => {
    if (!text) return;
    const s = snippet(text, q);
    if (s) hits.push({ date, where, text: s });
  };
  for (const n of notes) add(n.date, n.text.startsWith(TALK_NOTE_TITLE) ? 'talk' : `${n.kind} note`, n.text);
  for (const l of logs) {
    add(l.date, 'felt', l.feltLine);
    add(l.date, 'win', l.topWin);
    add(l.date, 'grateful', l.gratitude);
    add(l.date, 'lesson applied', l.lessonApplied);
    add(l.date, 'letter', l.briefMd);
    add(l.date, 'summary', l.summaryMd);
    add(l.date, 'answer to a rant', l.rantReplyMd);
    for (const v of Object.values(l.answers ?? {})) add(l.date, 'answer', v);
    for (const x of l.quests) add(l.date, x.by === 'talk' ? 'promise' : 'quest', x.text);
    for (const b of l.plan ?? []) add(l.date, 'plan', `${b.start}-${b.end} ${b.text}`);
    for (const w of l.warnings) add(l.date, 'warning', w);
    for (const w of l.insights) add(l.date, 'insight', w);
  }
  for (const n of nodes) {
    add(n.lastSeen, `mind web: ${n.label}`, `${n.label}. ${n.summaryMd}`);
    for (const f of n.facts) add(f.date, `mind web: ${n.label}`, f.text);
  }
  for (const p of people) add(contactDayKey(p.lastContact) ?? p.createdAt.slice(0, 10), `person: ${p.name}`, `${p.name}. ${p.notes ?? ''}`);
  if (!hits.length) return `Nothing written anywhere matches "${query}".`;
  hits.sort((a, b) => b.date.localeCompare(a.date));
  const shown = hits.slice(0, SEARCH_HITS);
  return [`# "${query}": ${hits.length} ${hits.length === 1 ? 'hit' : 'hits'}${hits.length > shown.length ? `, newest ${shown.length}` : ''}`, ...shown.map((h) => `- ${h.date} (${h.where}): ${h.text}`)].join('\n');
}

/** One life area: its active goals, its live routines, and what the mind web says about it. */
async function lookArea(name: string, today: string): Promise<string> {
  const id = areaOfName(name);
  if (!id) throw notFound('life area', name, AREAS.map((a) => a.id));
  const a = areaById(id);
  const [goals, routines, nodes] = await Promise.all([db.goals.toArray(), db.routines.toArray(), db.webNodes.toArray()]);
  const row = coverage(goals, routines).find((r) => r.area.id === id)!;
  const parked = goals.filter((g) => g.status !== 'active' && areaOf(g) === id);
  const until = notNow(nodes, today).get(id);
  const lines = [`# ${a.label} (${a.scope})`];
  if (until) lines.push(`He said not now to it: leave it until ${until} unless he brings it up.`);
  if (row.goals.length) {
    lines.push('Goals:');
    for (const g of row.goals) lines.push(`- ${g.title} [id ${g.id}] ${PILLAR_LABEL[g.pillar]}${g.targetDate ? `, by ${g.targetDate}` : ''}${g.area ? '' : ' (area from its pillar)'}`);
  } else lines.push('No active goal.');
  if (row.routines.length) {
    lines.push('Routines:');
    for (const r of row.routines) lines.push(`- ${r.name} [id ${r.id}] ${PILLAR_LABEL[r.pillar]}/${r.subStat}, weight ${r.weight}, ${daysText(r.days)}${r.area ? '' : ' (area from its sub-stat)'}`);
  } else lines.push('No routine.');
  if (parked.length) lines.push(`Not active: ${parked.map((g) => `${g.title} (${g.status === 'done' ? 'done' : 'parked'})`).join(', ')}`);
  const refs = new Set([...row.goals.map((g) => g.id), ...row.routines.map((r) => r.id)]);
  const facts = areaFacts(nodes, id, refs).slice(0, 12);
  if (facts.length) {
    lines.push('Mind web:');
    for (const f of facts) lines.push(`- ${f.date} ${f.label}: ${oneLine(f.text, 200)}`);
  }
  return lines.join('\n');
}

async function lookOrigin(): Promise<string> {
  const md = (await db.profile.get('me'))?.originSheetMd?.trim();
  return md ? `# Origin Sheet\n${md}` : 'There is no Origin Sheet yet: it is written during onboarding.';
}

/* ------------------------------------------------------------------ */
/* The tool                                                            */
/* ------------------------------------------------------------------ */

export async function runLook(host: { date: string }, input: Raw): Promise<string> {
  const profile = await db.profile.get('me');
  const rollover = profile?.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const excludeMoney = profile?.settings.excludeMoney === true;
  const what = str(input.what, 20)?.toLowerCase();
  const today = host.date;
  let text: string;
  switch (what) {
    case 'day': {
      const date = given(input.date) ? dayOf(input.date, today) : today;
      if (!date) throw new Error(`The date is 'today', 'yesterday' or YYYY-MM-DD.`);
      text = await lookDay(date, today, rollover);
      break;
    }
    case 'days': {
      const to = given(input.to) ? dayOf(input.to, today) : today;
      const from = given(input.from) ? dayOf(input.from, today) : to ? addDays(to, -6) : undefined;
      if (!from || !to) throw new Error('from and to are YYYY-MM-DD (or today, yesterday).');
      if (from > to) throw new Error(`${from} comes after ${to}.`);
      text = await lookDays(from, to, today, rollover);
      break;
    }
    case 'person':
    case 'goal':
    case 'routine': {
      const name = str(input.name, 100) ?? str(input.query, 100);
      if (!name) throw new Error(`Say which ${what} in name.`);
      text = what === 'person' ? await lookPerson(name, today) : what === 'goal' ? await lookGoal(name, today) : await lookRoutine(name, today, rollover);
      break;
    }
    case 'area': {
      const name = str(input.name, 40) ?? str(input.query, 40);
      if (!name) throw new Error(`Say which life area in name: ${AREAS.map((a) => a.id).join(', ')}.`);
      text = await lookArea(name, today);
      break;
    }
    case 'search': {
      const query = str(input.query, 100) ?? str(input.name, 100);
      if (!query) throw new Error('Say what to search for in query.');
      text = await lookSearch(query);
      break;
    }
    case 'origin':
      text = await lookOrigin();
      break;
    default: {
      const reader = what ? partLook(what) : undefined;
      if (!reader) throw new Error(`what is one of: ${['day', 'days', 'person', 'goal', 'routine', 'area', 'search', 'origin', ...partLookKinds()].join(', ')}.`);
      text = await reader(input, { date: today });
    }
  }
  return cap(text, excludeMoney);
}

function given(v: unknown): boolean {
  return v !== undefined && v !== null && v !== '';
}
