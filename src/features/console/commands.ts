/**
 * What the voice can do to the game. Claude decides where each thing the player says belongs and
 * calls one of these tools; every write goes through the same repositories the screens use. The
 * arguments arrive unchecked, so each field is coerced and range-checked here. Today's log and the
 * mind web are written at once (both can be edited afterwards); anything that changes the game itself
 * is only proposed, and applied when the player says yes in a later message or presses Apply.
 */
import { db } from '@/data/db';
import { newId } from '@/data/ids';
import { datedRepo } from '@/data/datedRepo';
import {
  dayLogRepo,
  foodRepo,
  gameRepo,
  mealRepo,
  noteRepo,
  profileRepo,
  replaceTimetableFrom,
  routineLogRepo,
  routineRepo,
  timetableRepo,
  MEAL_SLOTS,
} from '@/data/repo';
import { AREA_IDS, areaById, areaOfName, derivedArea } from '@/lib/game/areas';
import { GUIDE_PICK_KINDS, isPickKind, mergeGuide, type GuideMerge, type GuideUpdate } from '@/lib/game/guide';
import {
  PILLARS,
  PILLAR_LABEL,
  SUBSTATS,
  pillarFromLabel,
  type AreaId,
  type Circle,
  type Contact,
  type DayLog,
  type Goal,
  type Guide,
  type Food,
  type Meal,
  type MealSlot,
  type Milestone,
  type Nutrition,
  type Pillar,
  type PlanBlock,
  type Quest,
  type Routine,
  type Settings,
  type Skill,
  type TimetableEntry,
  type TimetableKind,
} from '@/data/types';
import { circleFrom, webRepo } from '@/data/webRepo';
import { rescoreNight } from '@/features/campfire/nightFlow';
import { goalRepo, milestoneRepo, personRepo, routineOrderRepo, skillRepo } from '@/features/editors/lib/repos';
import { DAY_LONG, DAY_SHORT, WEEK_ORDER, cleanDays, daysText, normalizeWindow } from '@/features/editors/lib/routines';
import { setQuestDone } from '@/features/morning/QuestList';
import { FOCUS_CHARS, isStage, overlaps, spanText } from '@/features/programs/stages';
import type { SampleTool, SampleToolInputSchema } from '@/lib/claude/host';
import { DEFAULT_ROLLOVER_HOUR, addDays, formatLongDate, formatShortDate, nowIso, weekdayOf } from '@/lib/dates';
import { pointsForLevel } from '@/lib/game/level';
import { parseMicros, scaleMicros } from '@/lib/intake/micros';
import { portionName } from '@/lib/nutrition';
import { formatScreen } from '@/lib/prompt/dayLog';
import { buildTimeline, formatMinute, gameMinute, parseTime } from '@/lib/schedule/schedule';
import { WEB_NODE_TYPES, webNodeTypeFrom, type WebLinkUpdate, type WebNodeUpdate } from '@/lib/web/types';
import { freshStart, freshStartSummary } from './fresh';
import { runLook } from './look';
import { hasPartFields, partDescribe, partFields, partLookKinds, partScreens, runParts, type PartKept } from './parts';
import { boolOf, dayKeyOf, given, list, obj, ranged, str, strings, trim1, type Raw } from './raw';
import { matchName, plainName } from './match';
import { dayMinute, readPeople, readSkills } from './queries';

/* ------------------------------------------------------------------ */
/* Where things are kept                                               */
/* ------------------------------------------------------------------ */

export type Shelf = 'log' | 'memory' | 'people' | 'game' | 'screen' | 'plan' | 'part';

export const SHELF_LABEL: Record<Shelf, string> = {
  log: "Today's log",
  memory: 'Mind web',
  people: 'People',
  game: 'The game',
  screen: 'Screen',
  plan: 'Day plan',
  // A part names its own shelf on each kept line (Kept.label).
  part: '',
};

/** One thing the voice did, with the place it went, shown under the reply. */
export interface Kept {
  shelf: Shelf;
  text: string;
  /** For shelf 'part': the part's own shelf name, and the screen its chip opens. */
  label?: string;
  path?: string;
}

/** Hand what the parts kept to the console as chips, and return the lines for the tool result. */
function keepParts(host: VoiceHost, kept: readonly PartKept[]): string[] {
  for (const k of kept) host.keep({ shelf: 'part', text: k.text, label: k.part.shelf.label, path: k.part.shelf.path });
  return kept.map((k) => k.text);
}

export type Targets = NonNullable<Settings['targets']>;

/** What an update_routine changes. `null` clears a value; a goal named by title is matched when applied. */
export type RoutinePatch = Partial<Pick<Routine, 'name' | 'pillar' | 'subStat' | 'weight' | 'days' | 'upside' | 'cost'>> & {
  window?: string | null;
  /** The life area; `null` goes back to the one its pillar and sub-stat give. */
  area?: AreaId | null;
  goalId?: string | null;
  goal?: string;
};

/** What an update_goal changes. `targetDate: null` removes the date. */
export type GoalPatch = Partial<Pick<Goal, 'title' | 'why' | 'pillar'>> & { targetDate?: string | null; area?: AreaId | null; page?: string | null; tracker?: string | null };

/** What an update_milestone changes. `null` removes the value; `done` closes (true) or reopens (false). */
export type MilestonePatch = { title?: string; from?: string | null; dueDate?: string | null; focus?: string | null; done?: boolean };

/** One slot of the weekly timetable, before it has dates. */
export type TimetableDraft = Omit<TimetableEntry, 'id' | 'createdAt' | 'updatedAt' | 'from' | 'to'>;

export type Change =
  | {
      kind: 'add_routine';
      name: string;
      pillar: Pillar;
      subStat: string;
      weight: number;
      days: number[];
      window?: string;
      upside: string;
      cost: string;
      /** The goal it serves: an active goal's id, or the title of a goal proposed with it. */
      goalId?: string;
      goal?: string;
      /** The life area, as Claude gave it. */
      area?: AreaId;
    }
  | { kind: 'update_routine'; id: string; name: string; set: RoutinePatch }
  | { kind: 'archive_routine'; id: string; name: string }
  | { kind: 'add_goal'; title: string; pillar: Pillar; why: string; targetDate?: string; area?: AreaId; page?: string; tracker?: string }
  | { kind: 'update_goal'; id: string; title: string; set: GoalPatch }
  | { kind: 'close_goal'; id: string; title: string; status: 'done' | 'paused' }
  /** With `from` it is a stage; `stageNo` is its place among the goal's stages when proposed. */
  | { kind: 'add_milestone'; goalId?: string; goal: string; title: string; dueDate?: string; from?: string; focus?: string; stageNo?: number }
  /** `stageNo`: its place among the goal's stages when it is (or becomes) a stage. */
  | { kind: 'update_milestone'; id: string; goalId: string; goal: string; title: string; set: MilestonePatch; stageNo?: number }
  | { kind: 'remove_milestone'; id: string; goalId: string; goal: string; title: string; stageNo?: number }
  | { kind: 'set_targets'; targets: Targets }
  /** The weekly timetable from the day it is applied; `days` limits it to those weekdays. */
  | { kind: 'set_timetable'; entries: TimetableDraft[]; days?: number[] }
  | { kind: 'set_state_of_me'; md: string }
  /** Counts as they were when proposed; `at` (ISO): only what existed then is retired. */
  | { kind: 'fresh_start'; routines: number; goals: number; at?: string }
  | { kind: 'add_person'; name: string; circle: Circle; closeness: number; contactEveryDays: number; wantCloser: boolean }
  | { kind: 'rate_skill'; id?: string; name: string; pillar: Pillar; level: number; why: string }
  | { kind: 'set_substat'; pillar: Pillar; subStat: string; level: number };

export const CHANGE_KINDS = [
  'add_routine',
  'update_routine',
  'archive_routine',
  'add_goal',
  'update_goal',
  'close_goal',
  'add_milestone',
  'update_milestone',
  'remove_milestone',
  'set_targets',
  'set_timetable',
  'set_state_of_me',
  'fresh_start',
  'add_person',
  'rate_skill',
  'set_substat',
] as const;

/** A change Claude proposed, waiting for the player's yes. */
export interface PendingChange {
  id: string;
  /** The message it was proposed in: a yes can only come in a later one. */
  turn: number;
  summary: string;
  change: Change;
  /** What Claude sent for it, so a proposal kept over a reload is parsed again before it can apply. */
  raw?: Raw;
  /** When it was proposed (epoch ms). */
  at?: number;
}

/** What the console gives the tools to work with. */
export interface VoiceHost {
  /** Today's day key. */
  date: string;
  /** The day whose letter holds the quests on screen, when there is one. */
  questDate?: string;
  /** Counts the player's messages. */
  turn: number;
  now: Date;
  navigate(path: string): void;
  focusPillar(pillar: Pillar): void;
  /** Send tonight's log once Claude has answered. */
  requestNight(): void;
  getPending(): PendingChange[];
  setPending(next: PendingChange[]): void;
  /**
   * The ids of the proposals as the prompt numbered them under "Proposed, waiting for a yes", taken
   * when the prompt was built. `decide` reads its numbers against this list, so a decide, an Apply or a
   * Drop earlier in the same answer cannot shift them; `propose` appends what it adds in this answer.
   * Left out, the numbers follow the list as it is at the moment of each call.
   */
  promptPending?: string[];
  keep(kept: Kept): void;
}

/* ------------------------------------------------------------------ */
/* Reading what Claude sent                                            */
/* ------------------------------------------------------------------ */

function pillarOf(v: unknown): Pillar | undefined {
  const s = str(v, 20);
  return s ? pillarFromLabel(s) : undefined;
}

function subStatOf(pillar: Pillar, v: unknown): string | undefined {
  const wanted = str(v, 30)?.toLowerCase();
  return wanted ? SUBSTATS[pillar].find((s) => s.toLowerCase() === wanted) : undefined;
}

/* ------------------------------------------------------------------ */
/* log: today's log                                                    */
/* ------------------------------------------------------------------ */

interface NumberField {
  key: keyof DayLog & string;
  label: string;
  min: number;
  max: number;
  int?: boolean;
  say: (v: number) => string;
}

export const NUMBER_FIELDS: readonly NumberField[] = [
  { key: 'weightKg', label: 'Weight in kg', min: 20, max: 300, say: (v) => `Weight ${v.toFixed(1)} kg` },
  { key: 'sleepHours', label: 'Sleep in hours', min: 0, max: 24, say: (v) => `Sleep ${trim1(v)} h` },
  { key: 'mood', label: 'Mood', min: 1, max: 5, int: true, say: (v) => `Mood ${v} of 5` },
  { key: 'stress', label: 'Stress', min: 1, max: 5, int: true, say: (v) => `Stress ${v} of 5` },
  { key: 'screenMin', label: 'Screen time in minutes', min: 0, max: 1440, int: true, say: (v) => `Screen ${formatScreen(v)}` },
  { key: 'waterL', label: 'Water in litres', min: 0, max: 15, say: (v) => `Water ${trim1(v)} L` },
  { key: 'steps', label: 'Steps', min: 0, max: 200_000, int: true, say: (v) => `Steps ${v.toLocaleString('en-IN')}` },
  { key: 'workoutMin', label: 'Workout minutes', min: 0, max: 1440, int: true, say: (v) => `Workout ${v} min` },
  { key: 'caffeineCups', label: 'Caffeine cups', min: 0, max: 30, say: (v) => `Caffeine ${trim1(v)} cups` },
  { key: 'alcoholDrinks', label: 'Alcohol drinks', min: 0, max: 50, say: (v) => `Alcohol ${trim1(v)} drinks` },
  { key: 'deepWorkHours', label: 'Deep work hours', min: 0, max: 24, say: (v) => `Deep work ${trim1(v)} h` },
  { key: 'urgesResisted', label: 'Urges resisted', min: 0, max: 500, int: true, say: (v) => `Urges resisted ${v}` },
  { key: 'scrollSessions', label: 'Scroll sessions', min: 0, max: 500, int: true, say: (v) => `Scroll sessions ${v}` },
];

const TEXT_FIELDS: readonly { key: keyof DayLog & string; say: (v: string) => string }[] = [
  { key: 'workoutType', say: (v) => `Workout: ${v}` },
  { key: 'feltLine', say: (v) => `How it felt: ${v}` },
  { key: 'topWin', say: (v) => `Win: ${v}` },
  { key: 'gratitude', say: (v) => `Grateful for: ${v}` },
];

const CONTACT_KINDS: readonly Contact['kind'][] = ['call', 'meet', 'text', 'other'];

/** Breakfast before 11, lunch before 16, dinner before 22, a snack after that and in the small hours. */
export function slotByClock(now: Date): MealSlot {
  const h = now.getHours();
  return h < 4 ? 'snack' : h < 11 ? 'breakfast' : h < 16 ? 'lunch' : h < 22 ? 'dinner' : 'snack';
}

/**
 * How a portion's amounts turn back into the saved meal's usual portion: by grams when both have them,
 * by count when both have one, as they are when the portion is the usual one. Undefined when the two
 * cannot be compared, so nothing wrong is saved on the meal.
 */
function savedFactor(food: Food, meal: Meal, count: number | undefined): number | undefined {
  const g = meal.nutrition?.grams;
  const fg = food.nutrition?.grams;
  if (g && fg) return fg / g;
  if (count !== undefined) return food.count ? food.count / count : undefined;
  return g === undefined ? 1 : undefined;
}

function estimateOf(m: Raw, grams: number | undefined): Nutrition | undefined {
  const kcal = ranged(m.kcal, 0, 6000);
  if (kcal === undefined) return undefined;
  const n: Nutrition = { kcal: Math.round(kcal) };
  if (grams !== undefined) n.grams = Math.round(grams);
  const protein = ranged(m.proteinG, 0, 500);
  const carbs = ranged(m.carbsG, 0, 1000);
  const fat = ranged(m.fatG, 0, 500);
  if (protein !== undefined) n.proteinG = Math.round(protein);
  if (carbs !== undefined) n.carbsG = Math.round(carbs);
  if (fat !== undefined) n.fatG = Math.round(fat);
  return n;
}

export interface RunResult {
  /** One line per thing written. */
  kept: string[];
  /** What was skipped, and why, for Claude to say or ask about. */
  problems: string[];
}

function finish(result: RunResult, nothing: string): RunResult {
  if (!result.kept.length) throw new Error(result.problems.length ? result.problems.join(' ') : nothing);
  return result;
}

/** How far back an open promise can still be ticked, and how far ahead one can already be. */
export const PROMISE_LOOKBACK_DAYS = 14;
const PROMISE_LOOKAHEAD_DAYS = 7;

/** The quests the log can tick: the latest letter's, and the promises from two weeks back to a week ahead. */
async function tickableQuests(host: VoiceHost): Promise<{ date: string; quest: Quest }[]> {
  const from = addDays(host.date, -PROMISE_LOOKBACK_DAYS);
  const to = addDays(host.date, PROMISE_LOOKAHEAD_DAYS);
  const logs = await db.dayLogs.where('date').between(from, to, true, true).toArray();
  const out: { date: string; quest: Quest }[] = [];
  const seen = new Set<string>();
  const add = (date: string, quest: Quest) => {
    const key = `${date}|${quest.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ date, quest });
  };
  if (host.questDate) for (const q of (await dayLogRepo.get(host.questDate))?.quests ?? []) add(host.questDate, q);
  for (const log of logs.sort((a, b) => a.date.localeCompare(b.date))) for (const q of log.quests) if (q.by === 'talk') add(log.date, q);
  return out;
}

/** How far back log writes. A wrong year from the model must not land in a day long gone. */
export const LOG_BACK_DAYS = 180;

/**
 * The day a log call is about: today, or the earlier day it names in `day`. For an earlier day the
 * clock the tools see is that day's noon, so nothing is stamped or sorted as if it happened now.
 */
export function logDayOf(raw: unknown, today: string): { date: string } | { problem: string } {
  if (!given(raw)) return { date: today };
  const date = dayKeyOf(raw, today);
  if (!date) return { problem: `day is 'yesterday' or YYYY-MM-DD; ${String(raw).slice(0, 20)} is neither, so nothing was logged.` };
  if (date > today) return { problem: `${date} has not happened yet, so nothing was logged. A day ahead is written with plan.` };
  if (date < addDays(today, -LOG_BACK_DAYS)) return { problem: `${date} is more than ${LOG_BACK_DAYS} days back, so nothing was logged. Check the year.` };
  return { date };
}

export async function runLog(real: VoiceHost, input: Raw): Promise<RunResult> {
  const day = logDayOf(input.day, real.date);
  if ('problem' in day) throw new Error(day.problem);
  const past = day.date !== real.date;
  // Every line kept for another day says which, in the result Claude reads and on the chip he sees.
  const mark = past ? ` (${formatShortDate(day.date)})` : '';
  const host: VoiceHost = past
    ? { ...real, date: day.date, now: new Date(`${day.date}T12:00:00`), keep: (k) => real.keep({ ...k, text: `${k.text}${mark}` }) }
    : real;
  const out: RunResult = { kept: [], problems: [] };
  const keep = (shelf: Shelf, text: string) => {
    out.kept.push(`${text}${mark}`);
    host.keep({ shelf, text });
  };

  const numbers = obj(input.numbers) ?? {};
  const changes: Record<string, unknown> = {};
  const said: string[] = [];
  for (const f of NUMBER_FIELDS) {
    if (!given(numbers[f.key])) continue;
    const n = ranged(numbers[f.key], f.min, f.max);
    if (n === undefined) {
      out.problems.push(`${f.label} has to be between ${f.min} and ${f.max}; ${String(numbers[f.key])} was not logged.`);
      continue;
    }
    const v = f.int ? Math.round(n) : Math.round(n * 100) / 100;
    changes[f.key] = v;
    said.push(f.say(v));
  }
  for (const f of TEXT_FIELDS) {
    const v = str(numbers[f.key], 240);
    if (!v) continue;
    changes[f.key] = v;
    said.push(f.say(v));
  }
  const phoneFree = boolOf(numbers.phoneFreeEvening);
  if (phoneFree !== undefined) {
    changes.phoneFreeEvening = phoneFree;
    said.push(phoneFree ? 'Phone-free evening' : 'Not a phone-free evening');
  } else if (given(numbers.phoneFreeEvening)) {
    out.problems.push(`phoneFreeEvening is true or false; ${String(numbers.phoneFreeEvening)} was not logged.`);
  }
  if (said.length) {
    await dayLogRepo.update(host.date, changes as Partial<DayLog>);
    for (const line of said) keep('log', line);
  }

  const ticks = list(input.routines);
  if (ticks.length) {
    const active = await routineRepo.listActive();
    let touched = false;
    for (const t of ticks) {
      const name = str(t.name, 80);
      if (!name) continue;
      // Left out means done; "false" as a string is a no, not a yes.
      const done = given(t.done) ? boolOf(t.done) : true;
      if (done === undefined) {
        out.problems.push(`done for "${name}" is true or false; ${String(t.done)} was not logged.`);
        continue;
      }
      const m = matchName(active, (r) => r.name, name);
      if (m.kind === 'none') out.problems.push(`There is no routine called "${name}".`);
      else if (m.kind === 'many') out.problems.push(`"${name}" could be ${m.names.join(' or ')}: ask which.`);
      else {
        await routineLogRepo.set(m.item.id, host.date, done);
        touched = true;
        keep('log', `${m.item.name}: ${done ? 'done' : 'not done'}`);
      }
    }
    // A night already sent is scored again, the way a late tick at the Campfire is.
    if (touched && (await dayLogRepo.get(host.date))?.closedAt) await rescoreNight(host.date);
  }

  for (const m of list(input.meals)) {
    const name = str(m.name, 80);
    if (!name) continue;
    const wantedSlot = str(m.slot, 12)?.toLowerCase();
    const slot = MEAL_SLOTS.find((s) => s === wantedSlot) ?? slotByClock(host.now);
    const count = ranged(m.count, 0.1, 100);
    const grams = ranged(m.grams, 1, 5000);
    const food = await foodRepo.ensure(name);
    const meal = await mealRepo.addPortion(host.date, food, slot, { grams, count });
    const read = parseMicros(m.micros);
    out.problems.push(...read.problems.map((p) => `${name}: ${p}`));
    const estimate = estimateOf(m, grams);
    if (estimate && read.micros) estimate.micros = read.micros;
    // A saved meal brings its own numbers; Claude's estimate only fills a portion that has none.
    const filled = meal.nutrition?.kcal !== undefined;
    if (estimate && !filled) {
      await mealRepo.setNutrition(meal.id, estimate, 'claude');
      if (!food.nutrition) await foodRepo.setNutrition(food.id, estimate, 'claude');
    } else if (read.micros && meal.nutrition && !meal.nutrition.micros) {
      // A saved meal from before micronutrients were followed: its macros stay as they are (his own
      // numbers included), and the micros are added beside them, on this portion and on the saved meal.
      await mealRepo.setNutrition(meal.id, { ...meal.nutrition, micros: read.micros }, meal.nutritionFrom ?? 'claude');
      const back = savedFactor(food, meal, count);
      const saved = back === undefined ? undefined : scaleMicros(read.micros, back);
      if (saved && food.nutrition && !food.nutrition.micros) await foodRepo.setNutrition(food.id, { ...food.nutrition, micros: saved }, food.nutritionFrom ?? 'claude');
    }
    const kcal = filled ? meal.nutrition?.kcal : estimate?.kcal;
    keep('log', `${slot[0]!.toUpperCase()}${slot.slice(1)}: ${portionName(food.name, count)}${kcal !== undefined ? `, about ${Math.round(kcal)} kcal` : ''}`);
  }

  for (const text of strings(input.notes, 500)) {
    await noteRepo.add(host.date, 'life', text);
    keep('log', `Note: ${text}`);
  }

  const contacts = list(input.contacts);
  if (contacts.length) {
    const people = await readPeople();
    for (const c of contacts) {
      const name = str(c.name, 60);
      if (!name) continue;
      const wantedKind = str(c.kind, 10)?.toLowerCase();
      const kind = CONTACT_KINDS.find((k) => k === wantedKind) ?? 'other';
      const note = str(c.note, 240);
      const m = matchName(people, (p) => p.name, name);
      if (m.kind === 'many') out.problems.push(`"${name}" could be ${m.names.join(' or ')}: ask which.`);
      else if (m.kind === 'one') {
        await personRepo.logContact(m.item.id, kind, host.date, note);
        keep('people', `${m.item.name}: ${kind === 'other' ? 'in touch' : kind}${past ? '' : ' today'}${note ? `, ${note}` : ''}`);
      } else {
        // Someone new is a change to the game: Claude proposes add_person and logs the contact after the yes.
        out.problems.push(`"${name}" is not in your people, so the contact was not logged. Propose add_person if they matter, then log it after the yes.`);
      }
    }
  }

  const quests = list(input.quests);
  if (quests.length) {
    const open = await tickableQuests(host);
    for (const q of quests) {
      const text = str(q.text, 240);
      if (!text) continue;
      const done = given(q.done) ? boolOf(q.done) : true;
      if (done === undefined) {
        out.problems.push(`done for "${text}" is true or false; ${String(q.done)} was not logged.`);
        continue;
      }
      const m = matchName(open, (x) => x.quest.text, text);
      if (m.kind === 'one') {
        await setQuestDone(m.item.date, m.item.quest.id, done);
        keep('log', `${m.item.quest.by === 'talk' ? 'Promise' : 'Quest'} ${done ? 'done' : 'reopened'}: ${m.item.quest.text}`);
      } else {
        out.problems.push(m.kind === 'many' ? `"${text}" could be more than one quest: ask which.` : `There is no quest or promise like "${text}".`);
      }
    }
  }

  const blocks = list(input.blocks);
  if (blocks.length) await tickBlocks(host, blocks.slice(0, 30), out, keep, past ? 'that day' : 'today');

  const parts = await runParts('log', input, host);
  out.kept.push(...keepParts(host, parts.kept).map((text) => `${text}${mark}`));
  out.problems.push(...parts.problems);
  return finish(out, 'Nothing to log was given.');
}

/** Tick (or untick) blocks of today's plan, found by their text. One read-modify-write of the day's plan. */
async function tickBlocks(host: VoiceHost, blocks: readonly Raw[], out: RunResult, keep: (shelf: Shelf, text: string) => void, day: 'today' | 'that day'): Promise<void> {
  const wanted: { text: string; done: boolean }[] = [];
  for (const b of blocks) {
    const text = str(b.text, 120);
    if (!text) continue;
    const done = given(b.done) ? boolOf(b.done) : true;
    if (done === undefined) out.problems.push(`done for the block "${text}" is true or false; ${String(b.done)} was not logged.`);
    else wanted.push({ text, done });
  }
  if (!wanted.length) return;
  const said: string[] = [];
  await db.transaction('rw', db.dayLogs, async () => {
    const plan = (await dayLogRepo.get(host.date))?.plan ?? [];
    if (!plan.length) {
      out.problems.push(`There is no plan for ${day}, so no block was ticked: write one with plan first.`);
      return;
    }
    const next = plan.map((p) => ({ ...p }));
    for (const w of wanted) {
      const m = matchName(next, (p) => p.text, w.text);
      if (m.kind === 'none') out.problems.push(`There is no block like "${w.text}" in ${day === 'today' ? "today's" : "that day's"} plan.`);
      else if (m.kind === 'many') out.problems.push(`"${w.text}" could be ${m.names.join(' or ')}: ask which.`);
      else {
        m.item.done = w.done;
        said.push(`Block ${w.done ? 'done' : 'not done'}: ${m.item.start}-${m.item.end} ${m.item.text}`);
      }
    }
    if (said.length) await dayLogRepo.update(host.date, { plan: next });
  });
  for (const line of said) keep('plan', line);
}

/* ------------------------------------------------------------------ */
/* remember: the mind web                                              */
/* ------------------------------------------------------------------ */

export async function runRemember(host: VoiceHost, input: Raw): Promise<RunResult> {
  const out: RunResult = { kept: [], problems: [] };
  await rememberRead(host, input, out);
  const nodes: WebNodeUpdate[] = [];
  for (const f of list(input.facts)) {
    const label = str(f.label, 60);
    const fact = str(f.fact, 280);
    if (!label || !fact) {
      out.problems.push('A fact needs a label and a sentence.');
      continue;
    }
    nodes.push({ type: webNodeTypeFrom(str(f.type, 12) ?? '') ?? 'topic', label, fact });
  }
  const links: WebLinkUpdate[] = [];
  for (const l of list(input.links)) {
    const from = str(l.from, 60);
    const to = str(l.to, 60);
    const relation = str(l.relation, 80);
    if (!from || !to || !relation) {
      out.problems.push('A link needs both ends and a relation.');
      continue;
    }
    links.push({ from, to, relation, note: str(l.note, 200) });
  }
  if (nodes.length || links.length) {
    await webRepo.applyWeb(host.date, { nodes, links, summaries: [] });
    for (const n of nodes) {
      const text = `${n.label}: ${n.fact}`;
      out.kept.push(text);
      host.keep({ shelf: 'memory', text });
    }
    for (const l of links) {
      const text = `${l.from} to ${l.to}: ${l.relation}`;
      out.kept.push(text);
      host.keep({ shelf: 'memory', text });
    }
  }
  const parts = await runParts('remember', input, host);
  out.kept.push(...keepParts(host, parts.kept));
  out.problems.push(...parts.problems);
  return finish(out, 'Nothing to remember was given.');
}

/** Read the guide fields of a remember call, refusing bad items one by one. */
export function guideUpdateOf(input: Raw): { update: GuideUpdate; problems: string[] } {
  const problems: string[] = [];
  const update: GuideUpdate = {};
  const overall = str(input.overall, 2000);
  if (overall) update.overall = overall;
  const areas: NonNullable<GuideUpdate['areas']> = [];
  for (const a of list(input.areas)) {
    const area = areaOfName(a.area);
    if (!area) {
      problems.push(`"${String(a.area)}" is not a life area (${AREA_IDS.join(', ')}); that read was not kept.`);
      continue;
    }
    areas.push({ area, state: str(a.state, 1000), next: str(a.next, 1000) });
  }
  if (areas.length) update.areas = areas;
  const picks: NonNullable<GuideUpdate['picks']> = [];
  for (const p of list(input.picks)) {
    const title = str(p.title, 300);
    const kind = typeof p.kind === 'string' ? p.kind.trim().toLowerCase() : p.kind;
    if (!isPickKind(kind)) {
      problems.push(`"${String(p.kind)}" is not a kind of pick (${GUIDE_PICK_KINDS.join(', ')}); ${title ? `"${title}"` : 'it'} was not kept.`);
      continue;
    }
    const why = str(p.why, 1000);
    if (!title || !why) {
      problems.push('A pick needs a title and why.');
      continue;
    }
    let area: AreaId | undefined;
    if (given(p.area)) {
      area = areaOfName(p.area);
      if (!area) problems.push(`"${String(p.area)}" is not a life area; "${title}" was kept without one.`);
    }
    picks.push({ kind, title, why, by: str(p.by, 300), area });
  }
  if (picks.length) update.picks = picks;
  const drops = strings(input.dropPicks, 300);
  if (drops.length) update.dropPicks = drops;
  return { update, problems };
}

/**
 * Read-modify-write of Claude's read, in one transaction on the profile. `change` gets the stored read
 * (undefined when none was written) and returns the new one.
 */
export async function writeGuide(change: (current: Guide | undefined) => Guide): Promise<Guide> {
  return db.transaction('rw', db.profile, async () => {
    const current = await profileRepo.get();
    const guide = change(current?.guide);
    await profileRepo.update({ guide });
    return guide;
  });
}

/** The guide half of remember: written at once, reported on the memory shelf. */
async function rememberRead(host: VoiceHost, input: Raw, out: RunResult): Promise<void> {
  const { update, problems } = guideUpdateOf(input);
  out.problems.push(...problems);
  if (!update.overall && !update.areas && !update.picks && !update.dropPicks) return;
  let merged: GuideMerge | undefined;
  await writeGuide((current) => {
    merged = mergeGuide(current, update, host.now.toISOString(), newId);
    return merged.guide;
  });
  const m = merged!;
  out.problems.push(...m.skipped);
  const keep = (text: string) => {
    out.kept.push(text);
    host.keep({ shelf: 'memory', text });
  };
  const parts = [...(m.overall ? ['overall'] : []), ...m.areas.map((a) => areaById(a).label)];
  if (parts.length) keep(`Read updated: ${parts.join(', ')}`);
  for (const p of m.added) keep(`Pick: ${p.title}`);
  for (const p of m.dismissed) keep(`Pick dismissed: ${p.title}`);
}

/* ------------------------------------------------------------------ */
/* show: screens and pillars                                           */
/* ------------------------------------------------------------------ */

export const SCREENS: Readonly<Record<string, { path: string; label: string }>> = {
  console: { path: '/', label: 'the console' },
  morning: { path: '/morning', label: 'Morning' },
  letter: { path: '/morning', label: 'the letter' },
  campfire: { path: '/campfire', label: 'the Campfire' },
  map: { path: '/map', label: 'the Map' },
  you: { path: '/you', label: 'You' },
  people: { path: '/people', label: 'People' },
  now: { path: '/now', label: 'the day timeline' },
  web: { path: '/web', label: 'the mind web' },
  progress: { path: '/progress', label: 'Progress' },
  vault: { path: '/vault', label: 'the Vault' },
  settings: { path: '/vault/settings', label: 'Settings' },
  timetable: { path: '/vault/timetable', label: 'the timetable' },
  letters: { path: '/vault/letters', label: 'the letters' },
  archive: { path: '/vault/archive', label: 'the archive' },
  routines: { path: '/edit/routines', label: 'the routines' },
  goals: { path: '/edit/goals', label: 'the goals' },
  skills: { path: '/edit/skills', label: 'the skills' },
  books: { path: '/edit/books', label: 'the books' },
  days: { path: '/edit/days', label: 'past days' },
  weekly: { path: '/campfire?view=weekly', label: 'the weekly review' },
  monthly: { path: '/campfire?view=monthly', label: 'the monthly digest' },
  journey: { path: '/journey', label: 'the journey' },
  read: { path: '/read', label: "Claude's read" },
  more: { path: '/more', label: 'everything else' },
  ...partScreens(),
};

export function runShow(host: VoiceHost, input: Raw): RunResult {
  const out: RunResult = { kept: [], problems: [] };
  const pillar = pillarOf(input.pillar);
  if (pillar) {
    host.focusPillar(pillar);
    out.kept.push(`Showing ${PILLAR_LABEL[pillar]}`);
  } else if (given(input.pillar)) {
    out.problems.push(`There is no pillar called ${String(input.pillar)}.`);
  }
  const wanted = str(input.screen, 20)?.toLowerCase();
  if (wanted) {
    const screen = SCREENS[wanted];
    if (screen) {
      host.navigate(screen.path);
      out.kept.push(`Opened ${screen.label}`);
    } else {
      out.problems.push(`There is no screen called ${wanted}.`);
    }
  }
  for (const text of out.kept) host.keep({ shelf: 'screen', text });
  return finish(out, 'Say which screen or pillar to show.');
}

/* ------------------------------------------------------------------ */
/* propose and decide: changes to the game                             */
/* ------------------------------------------------------------------ */

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function dayOf(d: unknown): number | undefined {
  const n = typeof d === 'number' ? d : typeof d === 'string' && /^\d$/.test(d.trim()) ? Number(d.trim()) : WEEKDAYS.indexOf(String(d).trim().toLowerCase().slice(0, 3));
  return Number.isInteger(n) && n >= 0 && n <= 6 ? n : undefined;
}

function daysOf(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  return cleanDays(v.map(dayOf).filter((n): n is number => n !== undefined));
}

/** Weekdays, refusing any that cannot be read (a misread day would widen a routine to every day). */
function strictDaysOf(v: unknown): number[] | string {
  if (!Array.isArray(v)) return 'days is a list of weekdays, 0 = Sunday to 6 = Saturday (or names like "mon").';
  const bad = v.filter((d) => dayOf(d) === undefined);
  if (bad.length) return `${bad.map((d) => JSON.stringify(d)).join(', ')} is not a weekday: days are 0 = Sunday to 6 = Saturday, or names like "mon".`;
  return daysOf(v);
}

/** A real 'YYYY-MM-DD'. */
function dateOf(v: unknown): string | undefined {
  const s = str(v, 10);
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined;
  const d = new Date(`${s}T12:00:00`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? undefined : s;
}

/** "none", "clear" or an explicit null: remove the value. */
function clears(v: unknown): boolean {
  return v === null || (typeof v === 'string' && /^(none|clear|no date|-)$/i.test(v.trim()));
}

/** Free text that keeps its lines, for the State of Me. */
function longText(v: unknown, max: number): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return s ? s.slice(0, max) : undefined;
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

const TARGET_FIELDS: readonly { key: keyof Targets; min: number; max: number; int?: boolean; say: (v: number) => string }[] = [
  { key: 'kcal', min: 500, max: 10_000, int: true, say: (v) => `${v.toLocaleString('en-IN')} kcal` },
  { key: 'proteinG', min: 10, max: 500, int: true, say: (v) => `${v} g protein` },
  { key: 'carbsG', min: 10, max: 1000, int: true, say: (v) => `${v} g carbs` },
  { key: 'fatG', min: 5, max: 400, int: true, say: (v) => `${v} g fat` },
  { key: 'waterL', min: 0.5, max: 10, say: (v) => `${trim1(v)} L water` },
  { key: 'steps', min: 500, max: 100_000, int: true, say: (v) => `${v.toLocaleString('en-IN')} steps` },
  { key: 'sleepHours', min: 3, max: 14, say: (v) => `${trim1(v)} h sleep` },
  { key: 'screenMin', min: 0, max: 1440, int: true, say: (v) => `${formatScreen(v)} of screen` },
];

export const STATE_OF_ME_WORDS = 400;
const TIMETABLE_KINDS: readonly TimetableKind[] = ['class', 'lab', 'break', 'minor'];
const MAX_TIMETABLE_ENTRIES = 80;

export interface ChangeContext {
  /** Routines still in the game. */
  routines: readonly Routine[];
  skills: readonly Skill[];
  /** Every goal, any status. Optional so older callers keep working. */
  goals?: readonly Goal[];
  /** Titles of goals proposed and not applied yet (in this proposal or waiting), so a milestone or routine can name one. */
  newGoals?: readonly string[];
  /** The proposal also starts fresh: names of routines about to be archived may be used again. */
  freshStart?: boolean;
  /** The people already in the game, so add_person does not add someone twice. */
  people?: readonly { name: string }[];
  /** Every milestone in the game (a stage is one with `from`). Optional so older callers keep working. */
  milestones?: readonly Milestone[];
  /**
   * Stages proposed and not applied yet (waiting, or earlier in this proposal), so the next stage of a
   * new program is numbered and checked for overlap. parseChange adds each stage it accepts.
   */
  stages?: ProposedStage[];
}

/** A stage that exists only as a proposal: its goal by id (when the goal exists) or by title. */
export interface ProposedStage {
  goalId?: string;
  goal: string;
  title: string;
  from: string;
  dueDate: string;
}

/** The stages a goal has (in the game, then proposed), as spans with their titles; `skip` leaves one out by id. */
function goalStages(ctx: ChangeContext, goalId: string | undefined, goal: string, skip?: string): { id?: string; title: string; from: string; dueDate: string }[] {
  const own = goalId ? (ctx.milestones ?? []).filter((m) => m.goalId === goalId && m.id !== skip && isStage(m) && !!m.dueDate) : [];
  const proposed = (ctx.stages ?? []).filter((s) => (goalId && s.goalId ? s.goalId === goalId : plainName(s.goal) === plainName(goal)));
  return [...own.map((m) => ({ id: m.id, title: m.title, from: m.from!, dueDate: m.dueDate! })), ...proposed];
}

/** Why a stage cannot have these dates (no end, an end before its start, a clash), or undefined when it can. */
function stageProblem(title: string, from: string, dueDate: string | undefined, others: readonly { title: string; from: string; dueDate: string }[]): string | undefined {
  if (!dueDate) return `The stage "${title}" needs a dueDate, its last day (YYYY-MM-DD), on or after its from (${from}).`;
  if (dueDate < from) return `The stage "${title}" ends (${dueDate}) before it starts (${from}): its dueDate must be on or after its from.`;
  const clash = others.find((o) => overlaps({ from, dueDate }, o));
  if (clash) return `The stage "${title}" (${from} to ${dueDate}) overlaps the stage "${clash.title}" (${clash.from} to ${clash.dueDate}): stages of one goal must not overlap, so move one.`;
  return undefined;
}

/** Its 1-based place among stages that start before it. */
function stageNoOf(from: string, others: readonly { from: string }[]): number {
  return others.filter((o) => o.from < from).length + 1;
}

/** The goal an update_milestone or remove_milestone names in goal (or goalId): an active goal, by id or title. */
function milestoneGoal(raw: Raw, ctx: ChangeContext): Goal | string {
  const name = str(raw.goalId, 100) ?? str(raw.goal, 100);
  if (!name) return 'Say which goal the milestone belongs to, in goal (its title or id).';
  const byId = (ctx.goals ?? []).find((g) => g.id === name);
  if (byId) return byId;
  const active = (ctx.goals ?? []).filter((g) => g.status === 'active');
  const m = matchName(active, (g) => g.title, name);
  if (m.kind === 'one') return m.item;
  return m.kind === 'many' ? `"${name}" could be ${m.names.join(' or ')}: ask which.` : `There is no active goal called "${name}".`;
}

/** A one-line focus, or undefined. */
function focusOf(v: unknown): string | undefined {
  return str(v, FOCUS_CHARS);
}

/** A page or tracker name on a goal. */
function nameField(v: unknown): string | undefined {
  return str(v, 80);
}

function findRoutine(raw: Raw, ctx: ChangeContext, verb: string): Routine | string {
  const id = str(raw.id, 40);
  const byId = id ? ctx.routines.find((r) => r.id === id) : undefined;
  if (byId) return byId;
  const name = str(raw.name, 60);
  if (!name) return `Say which routine to ${verb}.`;
  const m = matchName(ctx.routines, (r) => r.name, name);
  if (m.kind === 'one') return m.item;
  return m.kind === 'many' ? `"${name}" could be ${m.names.join(' or ')}: ask which.` : `There is no routine called "${name}".`;
}

function findGoal(raw: Raw, ctx: ChangeContext, verb: string, key: 'title' | 'goal' = 'title'): Goal | string {
  const active = (ctx.goals ?? []).filter((g) => g.status === 'active');
  const id = str(raw.id, 40) ?? str(raw.goalId, 40);
  const byId = id ? (ctx.goals ?? []).find((g) => g.id === id) : undefined;
  if (byId) return byId;
  const title = str(raw[key], 100) ?? str(raw.title, 100);
  if (!title) return `Say which goal to ${verb}.`;
  const m = matchName(active, (g) => g.title, title);
  if (m.kind === 'one') return m.item;
  return m.kind === 'many' ? `"${title}" could be ${m.names.join(' or ')}: ask which.` : `There is no active goal called "${title}".`;
}

/**
 * A goal named by a change, by id or by title: an active one (its id), or one proposed alongside (its
 * title, matched when applied). The context shows goal ids, so either can arrive.
 */
function goalRef(name: string | undefined, ctx: ChangeContext): { goalId?: string; goal?: string } | string {
  if (!name) return {};
  const byId = (ctx.goals ?? []).find((g) => g.id === name);
  if (byId) return byId.status === 'active' ? { goalId: byId.id, goal: byId.title } : `The goal "${byId.title}" is ${byId.status === 'done' ? 'done' : 'parked'}, not active: name an active goal.`;
  const active = (ctx.goals ?? []).filter((g) => g.status === 'active');
  const m = matchName(active, (g) => g.title, name);
  if (m.kind === 'one') return { goalId: m.item.id, goal: m.item.title };
  if (m.kind === 'many') return `"${name}" could be ${m.names.join(' or ')}: ask which.`;
  const proposed = matchName(ctx.newGoals ?? [], (t) => t, name);
  if (proposed.kind === 'one') return { goal: proposed.item };
  return `There is no active or proposed goal called "${name}".`;
}

/** The goal a routine or milestone names, in `goalId` or `goal` (an id or a title). */
function goalFieldOf(raw: Raw): unknown {
  return given(raw.goalId) ? raw.goalId : raw.goal;
}

function timetableEntriesOf(v: unknown): { entries: TimetableDraft[]; problems: string[] } {
  const entries: TimetableDraft[] = [];
  const problems: string[] = [];
  for (const e of list(v).slice(0, MAX_TIMETABLE_ENTRIES)) {
    const title = str(e.title, 80);
    const day = dayOf(e.day);
    const start = str(e.start, 5);
    const end = str(e.end, 5);
    const s = start ? parseTime(start) : undefined;
    const t = end ? parseTime(end) : undefined;
    if (!title || day === undefined || s === undefined || t === undefined || s >= t) {
      problems.push(`A timetable entry needs a title, a day (0-6 or a name), and a start before its end in HH:MM${title ? ` (${title})` : ''}.`);
      continue;
    }
    const wantedKind = str(e.kind, 10)?.toLowerCase();
    entries.push({
      day,
      start: formatMinute(s),
      end: formatMinute(t),
      title,
      kind: TIMETABLE_KINDS.find((k) => k === wantedKind) ?? 'class',
      room: str(e.room, 40),
      teacher: str(e.teacher, 60),
      code: str(e.code, 20),
    });
  }
  entries.sort((a, b) => a.day - b.day || a.start.localeCompare(b.start));
  return { entries, problems };
}

/** The `area` of a change: absent, "none" (back to the derived one, `null`), an area by id or label, or the reason it is not one. */
function areaField(v: unknown): AreaId | null | undefined | { problem: string } {
  if (!given(v)) return undefined;
  if (clears(v)) return null;
  return areaOfName(v) ?? { problem: `"${String(v).slice(0, 40)}" is not a life area: use one of ${AREA_IDS.join(', ')}.` };
}

/** Claude's proposal as a change the game can apply, or the reason it cannot be one. */
export function parseChange(raw: Raw, ctx: ChangeContext): Change | string {
  const kind = str(raw.kind, 20);
  const needsPillar = 'needs a pillar: Body, Skin, Mind, Work or Dopamine.';
  switch (kind) {
    case 'add_routine': {
      const name = str(raw.name, 60);
      if (!name) return 'A routine needs a name.';
      if (!ctx.freshStart && ctx.routines.some((r) => r.name.trim().toLowerCase() === name.toLowerCase())) return `There is already a routine called ${name}.`;
      const pillar = pillarOf(raw.pillar);
      if (!pillar) return `The routine ${name} ${needsPillar}`;
      const ref = goalRef(str(goalFieldOf(raw), 100), ctx);
      if (typeof ref === 'string') return ref;
      const subStat = given(raw.subStat) ? subStatOf(pillar, raw.subStat) : SUBSTATS[pillar][0];
      if (!subStat) return `${PILLAR_LABEL[pillar]} has these sub-stats: ${SUBSTATS[pillar].join(', ')}.`;
      const weight = given(raw.weight) ? ranged(raw.weight, 1, 5) : 2;
      if (weight === undefined) return `A routine weight is 1 to 5; ${String(raw.weight)} is not.`;
      const days = given(raw.days) ? strictDaysOf(raw.days) : [];
      if (typeof days === 'string') return days;
      const window = given(raw.window) && !clears(raw.window) ? normalizeWindow(str(raw.window, 20) ?? '') : undefined;
      if (window === null) return 'A window is "HH:MM-HH:MM", for example "06:30-07:00".';
      const area = areaField(raw.area);
      if (area && typeof area === 'object') return area.problem;
      return {
        kind,
        name,
        pillar,
        subStat,
        weight: Math.round(weight),
        days,
        window: window || undefined,
        upside: str(raw.upside, 160) ?? '',
        cost: str(raw.cost, 160) ?? '',
        ...ref,
        ...(area ? { area } : {}),
      };
    }
    case 'update_routine': {
      const r = findRoutine(raw, ctx, 'change');
      if (typeof r === 'string') return r;
      const set: RoutinePatch = {};
      const newName = str(raw.newName, 60);
      if (newName && newName !== r.name) {
        if (ctx.routines.some((x) => x.id !== r.id && x.name.trim().toLowerCase() === newName.toLowerCase())) return `There is already a routine called ${newName}.`;
        set.name = newName;
      }
      if (given(raw.pillar)) {
        const pillar = pillarOf(raw.pillar);
        if (!pillar) return `The routine ${r.name} ${needsPillar}`;
        if (pillar !== r.pillar) set.pillar = pillar;
      }
      const pillar = set.pillar ?? r.pillar;
      if (given(raw.subStat)) {
        const sub = subStatOf(pillar, raw.subStat);
        if (!sub) return `${PILLAR_LABEL[pillar]} has these sub-stats: ${SUBSTATS[pillar].join(', ')}.`;
        if (sub !== r.subStat || set.pillar) set.subStat = sub;
      } else if (set.pillar && !subStatOf(pillar, r.subStat)) {
        set.subStat = SUBSTATS[pillar][0];
      }
      if (given(raw.weight)) {
        const w = ranged(raw.weight, 1, 5);
        if (w === undefined) return `A routine weight is 1 to 5; ${String(raw.weight)} is not.`;
        if (Math.round(w) !== r.weight) set.weight = Math.round(w);
      }
      if (given(raw.days)) {
        const days = strictDaysOf(raw.days);
        if (typeof days === 'string') return days;
        set.days = days;
      }
      if (clears(raw.window) || raw.window === '') set.window = null;
      else if (given(raw.window)) {
        const w = normalizeWindow(str(raw.window, 20) ?? '');
        if (!w) return 'A window is "HH:MM-HH:MM", for example "06:30-07:00".';
        set.window = w;
      }
      const upside = str(raw.upside, 160);
      const cost = str(raw.cost, 160);
      if (upside) set.upside = upside;
      if (cost) set.cost = cost;
      const goalField = goalFieldOf(raw);
      if (given(goalField)) {
        if (clears(goalField)) set.goalId = null;
        else {
          const ref = goalRef(str(goalField, 100), ctx);
          if (typeof ref === 'string') return ref;
          set.goalId = ref.goalId ?? null;
          if (!ref.goalId) set.goal = ref.goal;
        }
      }
      const area = areaField(raw.area);
      if (area && typeof area === 'object') return area.problem;
      if (area === null && r.area) set.area = null;
      else if (area && area !== r.area) set.area = area;
      if (!Object.keys(set).length) return `Nothing about ${r.name} would change: say what to change.`;
      return { kind, id: r.id, name: r.name, set };
    }
    case 'archive_routine': {
      const r = findRoutine(raw, ctx, 'archive');
      return typeof r === 'string' ? r : { kind, id: r.id, name: r.name };
    }
    case 'add_goal': {
      const title = str(raw.title, 100);
      if (!title) return 'A goal needs a title.';
      const pillar = pillarOf(raw.pillar);
      if (!pillar) return `The goal ${title} ${needsPillar}`;
      if (given(raw.targetDate) && !clears(raw.targetDate) && !dateOf(raw.targetDate)) return 'A target date is YYYY-MM-DD.';
      const area = areaField(raw.area);
      if (area && typeof area === 'object') return area.problem;
      const page = clears(raw.page) ? undefined : nameField(raw.page);
      const tracker = clears(raw.tracker) ? undefined : nameField(raw.tracker);
      return { kind, title, pillar, why: str(raw.why, 240) ?? '', targetDate: dateOf(raw.targetDate), ...(area ? { area } : {}), ...(page ? { page } : {}), ...(tracker ? { tracker } : {}) };
    }
    case 'update_goal': {
      const g = findGoal(raw, ctx, 'change');
      if (typeof g === 'string') return g;
      const set: GoalPatch = {};
      const newTitle = str(raw.newTitle, 100);
      if (newTitle && newTitle !== g.title) set.title = newTitle;
      const why = str(raw.why, 240);
      if (why) set.why = why;
      if (clears(raw.targetDate)) set.targetDate = null;
      else if (given(raw.targetDate)) {
        const d = dateOf(raw.targetDate);
        if (!d) return 'A target date is YYYY-MM-DD.';
        set.targetDate = d;
      }
      if (given(raw.pillar)) {
        const pillar = pillarOf(raw.pillar);
        if (!pillar) return `The goal ${g.title} ${needsPillar}`;
        if (pillar !== g.pillar) set.pillar = pillar;
      }
      const area = areaField(raw.area);
      if (area && typeof area === 'object') return area.problem;
      if (area === null && g.area) set.area = null;
      else if (area && area !== g.area) set.area = area;
      for (const key of ['page', 'tracker'] as const) {
        if (!given(raw[key])) continue;
        if (clears(raw[key])) {
          if (g[key]) set[key] = null;
        } else {
          const v = nameField(raw[key]);
          if (v && v !== g[key]) set[key] = v;
        }
      }
      if (!Object.keys(set).length) return `Nothing about ${g.title} would change: say what to change.`;
      return { kind, id: g.id, title: g.title, set };
    }
    case 'close_goal': {
      const g = findGoal(raw, ctx, 'close');
      if (typeof g === 'string') return g;
      const wanted = str(raw.status, 10)?.toLowerCase();
      const status = wanted === 'done' ? 'done' : wanted === 'paused' || wanted === 'park' || wanted === 'parked' ? 'paused' : undefined;
      if (!status) return `Close ${g.title} as "done" or "paused".`;
      return { kind, id: g.id, title: g.title, status };
    }
    case 'add_milestone': {
      const title = str(raw.title, 100);
      if (!title) return 'A milestone needs a title.';
      // The goal may come as goal, goalId or id, each an id or a title.
      const goalName = str(raw.goalId, 100) ?? str(raw.goal, 100) ?? str(raw.id, 100);
      if (!goalName) return `Say which goal "${title}" is a milestone of, in goal (its title or id).`;
      const ref = goalRef(goalName, ctx);
      if (typeof ref === 'string') return ref;
      if (given(raw.dueDate) && !dateOf(raw.dueDate)) return 'A due date is YYYY-MM-DD.';
      const dueDate = dateOf(raw.dueDate);
      const goal = ref.goal ?? goalName;
      const focus = focusOf(raw.focus);
      if (!given(raw.from) || clears(raw.from)) return { kind, goalId: ref.goalId, goal, title, dueDate, ...(focus ? { focus } : {}) };
      const from = dateOf(raw.from);
      if (!from) return `A stage's from is its first day, YYYY-MM-DD; "${String(raw.from).slice(0, 20)}" is not.`;
      const others = goalStages(ctx, ref.goalId, goal);
      const problem = stageProblem(title, from, dueDate, others);
      if (problem) return problem;
      // Noted in the context, so the next stage of the same program (in this proposal, or restored with it)
      // is numbered after this one and checked against it.
      ctx.stages = [...(ctx.stages ?? []), { goalId: ref.goalId, goal, title, from, dueDate: dueDate! }];
      return { kind, goalId: ref.goalId, goal, title, dueDate, from, ...(focus ? { focus } : {}), stageNo: stageNoOf(from, others) };
    }
    case 'update_milestone':
    case 'remove_milestone': {
      const g = milestoneGoal(raw, ctx);
      if (typeof g === 'string') return g;
      const own = (ctx.milestones ?? []).filter((m) => m.goalId === g.id);
      const wanted = str(raw.title, 100);
      const msId = str(raw.id, 40);
      const byId = msId ? own.find((x) => x.id === msId) : undefined;
      if (!wanted && !byId) return `Say which milestone of "${g.title}" in title.`;
      const m = byId ? ({ kind: 'one', item: byId } as const) : matchName(own, (x) => x.title, wanted!);
      if (m.kind === 'many') return `"${wanted}" could be ${m.names.join(' or ')} in "${g.title}": ask which.`;
      if (m.kind === 'none') return own.length ? `"${g.title}" has no milestone called "${wanted}"; it has ${own.map((x) => x.title).join(', ')}.` : `"${g.title}" has no milestones yet.`;
      const ms = m.item;
      const placeOf = (from: string | undefined) => {
        if (!from) return undefined;
        return stageNoOf(from, goalStages(ctx, g.id, g.title, ms.id));
      };
      if (kind === 'remove_milestone') return { kind, id: ms.id, goalId: g.id, goal: g.title, title: ms.title, stageNo: placeOf(ms.from) };
      const set: MilestonePatch = {};
      const newTitle = str(raw.newTitle, 100);
      if (newTitle && newTitle !== ms.title) set.title = newTitle;
      if (given(raw.from)) {
        if (clears(raw.from)) {
          if (ms.from) set.from = null;
        } else {
          const from = dateOf(raw.from);
          if (!from) return `A stage's from is its first day, YYYY-MM-DD; "${String(raw.from).slice(0, 20)}" is not.`;
          if (from !== ms.from) set.from = from;
        }
      }
      if (given(raw.dueDate)) {
        if (clears(raw.dueDate)) {
          if (ms.dueDate) set.dueDate = null;
        } else {
          const due = dateOf(raw.dueDate);
          if (!due) return 'A due date is YYYY-MM-DD.';
          if (due !== ms.dueDate) set.dueDate = due;
        }
      }
      if (given(raw.focus)) {
        if (clears(raw.focus)) {
          if (ms.focus) set.focus = null;
        } else {
          const focus = focusOf(raw.focus);
          if (focus && focus !== ms.focus) set.focus = focus;
        }
      }
      const done = boolOf(raw.done);
      if (done !== undefined && done !== !!ms.doneAt) set.done = done;
      if (!Object.keys(set).length) return `Nothing about "${ms.title}" would change: say what to change.`;
      const from = set.from === null ? undefined : (set.from ?? ms.from);
      const dueDate = set.dueDate === null ? undefined : (set.dueDate ?? ms.dueDate);
      if (from && (set.from !== undefined || set.dueDate !== undefined)) {
        const problem = stageProblem(set.title ?? ms.title, from, dueDate, goalStages(ctx, g.id, g.title, ms.id));
        if (problem) return problem;
      }
      return { kind, id: ms.id, goalId: g.id, goal: g.title, title: ms.title, set, stageNo: placeOf(from) };
    }
    case 'set_targets': {
      const source = obj(raw.targets) ?? raw;
      const targets: Targets = {};
      for (const f of TARGET_FIELDS) {
        if (!given(source[f.key])) continue;
        const n = ranged(source[f.key], f.min, f.max);
        if (n === undefined) return `The ${f.key} target has to be between ${f.min} and ${f.max}; ${String(source[f.key])} is not, so nothing was proposed.`;
        targets[f.key] = f.int ? Math.round(n) : Math.round(n * 10) / 10;
      }
      return Object.keys(targets).length ? { kind, targets } : 'No target in range was given (kcal, proteinG, carbsG, fatG, waterL, steps, sleepHours, screenMin).';
    }
    case 'set_timetable': {
      if (!Array.isArray(raw.entries)) return 'set_timetable needs entries, a list of slots. To clear days, send entries [] with those days.';
      const { entries, problems } = timetableEntriesOf(raw.entries);
      if (problems.length && !entries.length) return problems.join(' ');
      if (problems.length) return `Some entries could not be read, so nothing was proposed: ${problems.join(' ')}`;
      const wantedDays = Array.isArray(raw.days) && raw.days.length ? strictDaysOf(raw.days) : undefined;
      if (typeof wantedDays === 'string') return wantedDays;
      const days = wantedDays;
      if (!entries.length && !days) return 'Empty entries would clear the whole timetable: to clear days, name them in days; to change slots, send every slot of those days.';
      const outside = days ? entries.filter((e) => !days.includes(e.day)) : [];
      if (outside.length) return `An entry falls on a day that is not being replaced (${daysText([outside[0]!.day])}): add that day to days, or leave days out to replace the whole week.`;
      return { kind, entries, days };
    }
    case 'set_state_of_me': {
      const md = longText(raw.md ?? raw.text, 6000);
      if (!md) return 'The State of Me needs its text in md.';
      const words = wordCount(md);
      if (words > STATE_OF_ME_WORDS + 50) return `Keep the State of Me to about ${STATE_OF_ME_WORDS} words; this one has ${words}.`;
      return { kind, md };
    }
    case 'fresh_start': {
      const routines = ctx.routines.length;
      const goals = (ctx.goals ?? []).filter((g) => g.status === 'active').length;
      if (!routines && !goals) return 'There is nothing to retire: no routine and no active goal.';
      return { kind, routines, goals, at: nowIso() };
    }
    case 'add_person': {
      const name = str(raw.name, 60);
      if (!name) return 'A person needs a name.';
      const known = (ctx.people ?? []).find((p) => plainName(p.name) === plainName(name));
      if (known) return `${known.name} is already in your people: log the contact with log instead (for someone else of that name, add a surname).`;
      const closeness = given(raw.closeness) ? ranged(raw.closeness, 1, 5) : 3;
      if (closeness === undefined) return `Closeness is 1 to 5; ${String(raw.closeness)} is not.`;
      const every = given(raw.contactEveryDays) ? ranged(raw.contactEveryDays, 1, 365) : 14;
      if (every === undefined) return `contactEveryDays is 1 to 365; ${String(raw.contactEveryDays)} is not.`;
      return {
        kind,
        name,
        circle: circleFrom(str(raw.circle, 20)),
        closeness: Math.round(closeness),
        contactEveryDays: Math.round(every),
        wantCloser: boolOf(raw.wantCloser) === true,
      };
    }
    case 'rate_skill': {
      const name = str(raw.name, 60);
      if (!name) return 'A skill needs a name.';
      const level = ranged(raw.level, 1, 100);
      if (level === undefined) return `The level for ${name} has to be between 1 and 100.`;
      const why = str(raw.why, 200) ?? '';
      const rounded = Math.round(level * 10) / 10;
      const m = matchName(ctx.skills, (s) => s.name, name);
      if (m.kind === 'many') return `"${name}" could be ${m.names.join(' or ')}: ask which.`;
      if (m.kind === 'one') return { kind, id: m.item.id, name: m.item.name, pillar: m.item.pillar, level: rounded, why };
      const pillar = pillarOf(raw.pillar);
      return pillar ? { kind, name, pillar, level: rounded, why } : `The new skill ${name} ${needsPillar}`;
    }
    case 'set_substat': {
      const pillar = pillarOf(raw.pillar);
      if (!pillar) return `A sub-stat ${needsPillar}`;
      const subStat = subStatOf(pillar, raw.subStat);
      if (!subStat) return `${PILLAR_LABEL[pillar]} has these sub-stats: ${SUBSTATS[pillar].join(', ')}.`;
      const level = ranged(raw.level, 0, 80);
      return level === undefined ? 'A sub-stat level has to be between 0 and 80.' : { kind, pillar, subStat, level: Math.round(level * 10) / 10 };
    }
    default:
      return `There is no change called ${kind ?? 'that'}. Use one of: ${CHANGE_KINDS.join(', ')}.`;
  }
}

function routinePatchText(set: RoutinePatch): string {
  const parts: string[] = [];
  if (set.name) parts.push(`rename to "${set.name}"`);
  if (set.pillar || set.subStat) parts.push(`${set.pillar ? PILLAR_LABEL[set.pillar] : ''}${set.pillar && set.subStat ? '/' : ''}${set.subStat ?? ''}`);
  if (set.weight !== undefined) parts.push(`weight ${set.weight}`);
  if (set.days) parts.push(daysText(set.days));
  if (set.window === null) parts.push('no window');
  else if (set.window) parts.push(set.window);
  if (set.upside) parts.push(`upside: ${set.upside}`);
  if (set.cost) parts.push(`cost: ${set.cost}`);
  if (set.area === null) parts.push('area from its pillar');
  else if (set.area) parts.push(`area ${areaById(set.area).label}`);
  if (set.goalId === null && !set.goal) parts.push('no goal');
  else if (set.goal) parts.push(`for "${set.goal}"`);
  else if (set.goalId) parts.push('linked to a goal');
  return parts.join(', ');
}

function timetableText(c: Extract<Change, { kind: 'set_timetable' }>): string {
  const scope = c.days ? c.days.map((d) => DAY_LONG[d]).join(', ') : 'the timetable';
  if (!c.entries.length) return `Clear ${scope} from today on`;
  const perDay = WEEK_ORDER.map((d) => ({ d, n: c.entries.filter((e) => e.day === d).length })).filter((x) => x.n);
  const count = `${c.entries.length} ${c.entries.length === 1 ? 'slot' : 'slots'}`;
  return `Replace ${scope} from today on: ${count} (${perDay.map((x) => `${DAY_SHORT[x.d]} ${x.n}`).join(', ')}). Past days keep the old one`;
}

/** ", area Money" when the area given is not the one the pillar and sub-stat give; nothing otherwise. */
function areaNote(area: AreaId | undefined, pillar: Pillar, subStat?: string): string {
  return area && area !== derivedArea(pillar, subStat) ? `, area ${areaById(area).label}` : '';
}

/** One line a person can say yes to. */
export function summarizeChange(c: Change): string {
  switch (c.kind) {
    case 'add_routine':
      return `Add the routine "${c.name}" (${PILLAR_LABEL[c.pillar]}/${c.subStat}, weight ${c.weight}, ${daysText(c.days)}${c.window ? `, ${c.window}` : ''}${c.goal ? `, for "${c.goal}"` : ''}${areaNote(c.area, c.pillar, c.subStat)})`;
    case 'update_routine':
      return `Change the routine "${c.name}": ${routinePatchText(c.set)}`;
    case 'archive_routine':
      return `Archive the routine "${c.name}"`;
    case 'add_goal':
      return `Add the goal "${c.title}" (${PILLAR_LABEL[c.pillar]}${c.targetDate ? `, by ${formatLongDate(c.targetDate)}` : ''}${areaNote(c.area, c.pillar)}${c.page ? `, method in the page "${c.page}"` : ''}${c.tracker ? `, measured by ${c.tracker}` : ''})`;
    case 'update_goal': {
      const parts: string[] = [];
      if (c.set.title) parts.push(`retitle to "${c.set.title}"`);
      if (c.set.pillar) parts.push(PILLAR_LABEL[c.set.pillar]);
      if (c.set.targetDate === null) parts.push('no target date');
      else if (c.set.targetDate) parts.push(`by ${formatLongDate(c.set.targetDate)}`);
      if (c.set.why) parts.push(`why: ${c.set.why}`);
      if (c.set.area === null) parts.push('area from its pillar');
      else if (c.set.area) parts.push(`area ${areaById(c.set.area).label}`);
      if (c.set.page === null) parts.push('no method page');
      else if (c.set.page) parts.push(`method in the page "${c.set.page}"`);
      if (c.set.tracker === null) parts.push('no tracker');
      else if (c.set.tracker) parts.push(`measured by ${c.set.tracker}`);
      return `Change the goal "${c.title}": ${parts.join(', ')}`;
    }
    case 'close_goal':
      return c.status === 'done' ? `Mark the goal "${c.title}" done` : `Park the goal "${c.title}"`;
    case 'add_milestone':
      if (c.from) return `Add stage ${c.stageNo ?? 1} to ${c.goal}: ${c.title}, ${spanText({ from: c.from, dueDate: c.dueDate })}${c.focus ? `. Focus: ${c.focus}` : ''}`;
      return `Add the milestone "${c.title}" to "${c.goal}"${c.dueDate ? `, due ${formatLongDate(c.dueDate)}` : ''}`;
    case 'update_milestone': {
      const what = c.stageNo ? `stage ${c.stageNo} of ${c.goal} (${c.title})` : `the milestone "${c.title}" of "${c.goal}"`;
      const { done, ...rest } = c.set;
      if (done !== undefined && !Object.keys(rest).length) return `${done ? 'Close' : 'Reopen'} ${what}`;
      const parts: string[] = [];
      if (rest.title) parts.push(`rename to "${rest.title}"`);
      if (rest.from === null) parts.push('no start, so it is a milestone, not a stage');
      if (rest.from) parts.push(`starts ${formatShortDate(rest.from)}`);
      if (rest.dueDate) parts.push(`${c.stageNo ? 'ends' : 'due'} ${formatShortDate(rest.dueDate)}`);
      if (rest.dueDate === null) parts.push('no due date');
      if (rest.focus === null) parts.push('no focus');
      else if (rest.focus) parts.push(`focus: ${rest.focus}`);
      if (done !== undefined) parts.push(done ? 'close it' : 'reopen it');
      return `Change ${what}: ${parts.join(', ')}`;
    }
    case 'remove_milestone':
      return c.stageNo ? `Remove stage ${c.stageNo} from ${c.goal}: ${c.title}` : `Remove the milestone "${c.title}" from "${c.goal}"`;
    case 'set_targets':
      return `Set daily targets: ${TARGET_FIELDS.filter((f) => c.targets[f.key] !== undefined)
        .map((f) => f.say(c.targets[f.key]!))
        .join(', ')}`;
    case 'set_timetable':
      return timetableText(c);
    case 'set_state_of_me': {
      const first = c.md.replace(/^#.*\n/, '').trim().split(/(?<=[.!?])\s/)[0] ?? '';
      return `Rewrite the State of Me (${wordCount(c.md)} words): ${first.slice(0, 120)}`;
    }
    case 'fresh_start':
      return freshStartSummary(c.routines, c.goals);
    case 'add_person':
      return `Add ${c.name} to your people (${c.circle}, in touch every ${c.contactEveryDays} days)`;
    case 'rate_skill':
      return `${c.id ? 'Set' : 'Add the skill'} ${c.name} ${c.id ? 'to' : 'at'} ${trim1(c.level)} of 100${c.why ? `: ${c.why}` : ''}`;
    case 'set_substat':
      return `Set ${PILLAR_LABEL[c.pillar]}/${c.subStat} to level ${c.level.toFixed(1)}`;
  }
}

/** The active goal a change names by title, when it was proposed before the goal existed. */
async function activeGoalId(title: string): Promise<string> {
  const active = await db.goals.filter((g) => g.status === 'active').toArray();
  const m = matchName(active, (g) => g.title, title);
  if (m.kind === 'one') return m.item.id;
  throw new Error(m.kind === 'many' ? `"${title}" could be ${m.names.join(' or ')}.` : `There is no active goal called "${title}" yet: apply the goal first.`);
}

/** Write one confirmed change through the repositories the editors use. */
export async function applyChange(c: Change, date: string): Promise<void> {
  switch (c.kind) {
    case 'add_routine':
      await routineRepo.create({
        name: c.name,
        pillar: c.pillar,
        subStat: c.subStat,
        weight: c.weight,
        days: c.days,
        window: c.window,
        upside: c.upside,
        cost: c.cost,
        goalId: c.goalId ?? (c.goal ? await activeGoalId(c.goal) : undefined),
        ...(c.area ? { area: c.area } : {}),
        streak: 0,
        shields: 1,
        archived: false,
        sortOrder: await routineOrderRepo.nextSortOrder(),
      });
      break;
    case 'update_routine': {
      const cur = await db.routines.get(c.id);
      if (!cur || cur.archived) throw new Error(`The routine ${c.name} is no longer in the game.`);
      const { window, goalId, goal, area, ...rest } = c.set;
      const changes: Partial<Routine> = { ...rest };
      if (area !== undefined) changes.area = area ?? undefined;
      if (window !== undefined) changes.window = window ?? undefined;
      if (goal) changes.goalId = await activeGoalId(goal);
      else if (goalId !== undefined) changes.goalId = goalId ?? undefined;
      await routineRepo.update(c.id, changes);
      break;
    }
    case 'archive_routine':
      await routineRepo.update(c.id, { archived: true, archivedAt: nowIso() });
      break;
    case 'add_goal':
      await goalRepo.save(
        { pillar: c.pillar, title: c.title, why: c.why, targetDate: c.targetDate, status: 'active', ...(c.area ? { area: c.area } : {}), ...(c.page ? { page: c.page } : {}), ...(c.tracker ? { tracker: c.tracker } : {}) },
        [],
        [],
      );
      break;
    case 'update_goal': {
      const { targetDate, area, page, tracker, ...rest } = c.set;
      const changes: Partial<Goal> = { ...rest };
      if (area !== undefined) changes.area = area ?? undefined;
      if (page !== undefined) changes.page = page ?? undefined;
      if (tracker !== undefined) changes.tracker = tracker ?? undefined;
      if (targetDate !== undefined) changes.targetDate = targetDate ?? undefined;
      if (!(await goalRepo.update(c.id, changes))) throw new Error(`The goal ${c.title} is no longer there.`);
      break;
    }
    case 'close_goal':
      if (!(await goalRepo.update(c.id, { status: c.status }))) throw new Error(`The goal ${c.title} is no longer there.`);
      break;
    case 'add_milestone': {
      const goalId = c.goalId ?? (await activeGoalId(c.goal));
      if (c.from) {
        // The game may have moved since the proposal: check the stage against the goal's stages as they are now.
        const others = (await db.milestones.where('goalId').equals(goalId).toArray()).filter((m) => isStage(m) && !!m.dueDate);
        const problem = stageProblem(c.title, c.from, c.dueDate, others.map((m) => ({ title: m.title, from: m.from!, dueDate: m.dueDate! })));
        if (problem) throw new Error(problem);
      }
      await milestoneRepo.add(goalId, { title: c.title, dueDate: c.dueDate, ...(c.from ? { from: c.from } : {}), ...(c.focus ? { focus: c.focus } : {}) });
      break;
    }
    case 'update_milestone': {
      const cur = await db.milestones.get(c.id);
      if (!cur) throw new Error(`The milestone "${c.title}" of "${c.goal}" is no longer there.`);
      const { done, title, from, dueDate, focus } = c.set;
      const next = { from: from === null ? undefined : (from ?? cur.from), dueDate: dueDate === null ? undefined : (dueDate ?? cur.dueDate) };
      if (next.from && (from !== undefined || dueDate !== undefined)) {
        const others = (await db.milestones.where('goalId').equals(cur.goalId).toArray()).filter((m) => m.id !== cur.id && isStage(m) && !!m.dueDate);
        const problem = stageProblem(title ?? cur.title, next.from, next.dueDate, others.map((m) => ({ title: m.title, from: m.from!, dueDate: m.dueDate! })));
        if (problem) throw new Error(problem);
      }
      const changes: Partial<Milestone> = {};
      if (title) changes.title = title;
      if (from !== undefined) changes.from = from ?? undefined;
      if (dueDate !== undefined) changes.dueDate = dueDate ?? undefined;
      if (focus !== undefined) changes.focus = focus ?? undefined;
      if (done !== undefined) changes.doneAt = done ? nowIso() : undefined;
      await milestoneRepo.update(c.id, changes);
      break;
    }
    case 'remove_milestone':
      await milestoneRepo.remove(c.id);
      break;
    case 'set_targets':
      await profileRepo.updateSettingsWith((cur) => ({ targets: { ...cur.targets, ...c.targets } }));
      break;
    case 'set_timetable':
      await replaceTimetableFrom(date, c.entries, c.days);
      break;
    case 'set_state_of_me':
      await profileRepo.update({ stateOfMeMd: c.md, stateOfMeAt: nowIso() });
      break;
    case 'fresh_start':
      await freshStart({ before: c.at });
      break;
    case 'add_person':
      await personRepo.create({ name: c.name, circle: c.circle, closeness: c.closeness, wantCloser: c.wantCloser, contactEveryDays: c.contactEveryDays });
      break;
    case 'rate_skill':
      if (c.id) await skillRepo.update(c.id, { level: c.level, lastAssessedAt: nowIso() });
      else await skillRepo.create({ name: c.name, pillar: c.pillar, level: c.level, hours: 0, milestones: [], lastAssessedAt: nowIso(), sortOrder: await skillRepo.nextSortOrder() });
      break;
    case 'set_substat':
      await gameRepo.setSubStatPoints(c.pillar, c.subStat, pointsForLevel(c.level));
      break;
  }
  // New goals, routines, skills and people get their node in the mind web, as after a nightly reply.
  await webRepo.linkExisting(date);
}

/** The changes Claude sent: `changes: [...]`, one `change: {...}`, or a single change at the top level. */
function rawChanges(input: Raw): Raw[] {
  if (Array.isArray(input.changes)) return list(input.changes);
  const one = obj(input.change) ?? obj(input.changes);
  if (one) return [one];
  return given(input.kind) ? [input] : [];
}

/** A JSON copy of what Claude sent, or undefined when it cannot be one. */
function plainCopy(raw: Raw): Raw | undefined {
  try {
    const copy: unknown = JSON.parse(JSON.stringify(raw));
    return obj(copy);
  } catch {
    return undefined;
  }
}

/**
 * What parseChange reads the game against, read now: `raws` are the changes being parsed together, and
 * `waiting` the proposals already waiting, so a routine can name a goal proposed beside it or before.
 */
export async function readChangeContext(raws: readonly Raw[], waiting: readonly PendingChange[]): Promise<ChangeContext> {
  const newGoals = [
    ...waiting.map((p) => p.change).filter((c): c is Extract<Change, { kind: 'add_goal' }> => c.kind === 'add_goal').map((c) => c.title),
    ...raws.filter((r) => str(r.kind, 20) === 'add_goal').map((r) => str(r.title, 100)).filter((t): t is string => !!t),
  ];
  const [routines, skills, goals, people, milestones] = await Promise.all([routineRepo.listActive(), readSkills(), db.goals.toArray(), readPeople(), db.milestones.toArray()]);
  const stages: ProposedStage[] = waiting
    .map((p) => p.change)
    .filter((c): c is Extract<Change, { kind: 'add_milestone' }> => c.kind === 'add_milestone' && !!c.from && !!c.dueDate)
    .map((c) => ({ goalId: c.goalId, goal: c.goal, title: c.title, from: c.from!, dueDate: c.dueDate! }));
  return {
    routines,
    skills,
    goals,
    people,
    milestones,
    stages,
    newGoals,
    freshStart: raws.some((r) => str(r.kind, 20) === 'fresh_start') || waiting.some((p) => p.change.kind === 'fresh_start'),
  };
}

export async function runPropose(host: VoiceHost, input: Raw): Promise<{ proposed: string[]; problems: string[] }> {
  const raws = rawChanges(input);
  if (!raws.length) throw new Error('No change was given: send changes, a list of {kind, ...}.');
  const ctx = await readChangeContext(raws, host.getPending());
  const proposed: PendingChange[] = [];
  const problems: string[] = [];
  const at = host.now.getTime();
  for (const raw of raws) {
    const change = parseChange(raw, ctx);
    if (typeof change === 'string') problems.push(change);
    else {
      const copy = plainCopy(raw);
      proposed.push({ id: newId(), turn: host.turn, summary: summarizeChange(change), change, ...(copy ? { raw: copy } : {}), at });
    }
  }
  if (!proposed.length) throw new Error(problems.join(' '));
  // Read again: another tool of this round may have changed the list while this one was reading.
  const before = host.getPending();
  host.setPending([...before, ...proposed]);
  // Numbered after the list the prompt showed, so the numbers decide reads stay the ones said.
  let first = before.length;
  if (host.promptPending) {
    first = host.promptPending.length;
    host.promptPending = [...host.promptPending, ...proposed.map((p) => p.id)];
  }
  return { proposed: proposed.map((p, i) => `${first + i + 1}. ${p.summary}`), problems };
}

function yesOf(input: Raw): boolean | undefined {
  if (typeof input.yes === 'boolean') return input.yes;
  const word = str(input.yes, 10)?.toLowerCase() ?? str(input.decision, 10)?.toLowerCase();
  if (word === 'true' || word === 'yes' || word === 'confirm') return true;
  if (word === 'false' || word === 'no' || word === 'drop') return false;
  return undefined;
}

/** Which items one side of a decide names: some numbers, all of them, or none. */
interface Wanted {
  all: boolean;
  nums: unknown[];
}

function wantedOf(v: unknown): Wanted {
  if (v === true || (typeof v === 'string' && v.trim().toLowerCase() === 'all')) return { all: true, nums: [] };
  if (Array.isArray(v)) return { all: false, nums: v };
  return given(v) && v !== false ? { all: false, nums: [v] } : { all: false, nums: [] };
}

function merge(a: Wanted, b: Wanted): Wanted {
  return { all: a.all || b.all, nums: [...a.nums, ...b.nums] };
}

/** What the player chose, from `apply` / `drop` (or `yes` / `no` as lists), and the older `yes` + `items`. */
function choicesOf(input: Raw): { apply: Wanted; drop: Wanted } {
  let apply = merge(wantedOf(input.apply), Array.isArray(input.yes) ? wantedOf(input.yes) : wantedOf(undefined));
  let drop = merge(wantedOf(input.drop), Array.isArray(input.no) ? wantedOf(input.no) : wantedOf(undefined));
  const yes = Array.isArray(input.yes) ? undefined : yesOf(input);
  if (yes !== undefined) {
    const items = given(input.items) ? wantedOf(input.items) : { all: true, nums: [] };
    if (yes) apply = merge(apply, items);
    else drop = merge(drop, items);
  }
  return { apply, drop };
}

export interface DecideResult {
  applied?: string[];
  dropped?: string[];
  failed?: string[];
  problems?: string[];
  /** What is still waiting, with the numbers this answer uses for it. */
  waiting?: string[];
}

/** A fresh start goes first, so it never retires what the same batch adds. */
export function inApplyOrder<T extends { change: Change }>(list: readonly T[]): T[] {
  return [...list.filter((p) => p.change.kind === 'fresh_start'), ...list.filter((p) => p.change.kind !== 'fresh_start')];
}

/**
 * Apply and drop proposals by number in one call: `apply: [1, 3], drop: [2]` ("all" for every one);
 * the older `yes: true | false` with `items` (all when left out) still works. Numbers are 1-based and
 * read against the list the prompt showed (`host.promptPending`), followed by what was proposed in this
 * answer, so they do not move while the answer is written; an item that has left the list since is
 * reported by its number and skipped. Without that list they follow the live list. Only proposals made
 * before this message can be applied; a fresh start applies first. Each item leaves the list before it
 * is applied, so nothing applies twice; one that fails goes back to its place and is reported.
 */
export async function runDecide(host: VoiceHost, input: Raw): Promise<DecideResult> {
  const { apply, drop } = choicesOf(input);
  if (!apply.all && !apply.nums.length && !drop.all && !drop.nums.length) {
    throw new Error('Say what to do: apply [numbers] and drop [numbers], or yes: true / false for all of them.');
  }
  if (apply.all && drop.all) throw new Error('Apply all and drop all at once cannot both be meant: ask which.');
  const live = host.getPending();
  const byId = new Map(live.map((p) => [p.id, p]));
  const order = host.promptPending ?? live.map((p) => p.id);
  const numberOf = (p: PendingChange) => order.indexOf(p.id) + 1;
  if (!order.some((id) => byId.has(id))) throw new Error('Nothing is waiting for a yes.');
  const problems: string[] = [];

  const pick = (w: Wanted): Set<PendingChange> => {
    const out = new Set<PendingChange>();
    for (const n of w.nums) {
      const i = ranged(n, 1, order.length);
      if (i === undefined || !Number.isInteger(i)) {
        problems.push(order.length ? `There is no item ${String(n)}; the list runs 1 to ${order.length}.` : `There is no item ${String(n)}.`);
        continue;
      }
      const p = byId.get(order[i - 1]!);
      if (p) out.add(p);
      else problems.push(`Item ${i} is no longer waiting (applied or dropped already), so it was skipped.`);
    }
    return out;
  };
  const named = { apply: pick(apply), drop: pick(drop) };
  for (const p of named.apply) {
    if (!named.drop.has(p)) continue;
    problems.push(`Item ${numberOf(p)} was both applied and dropped, so it was left waiting: ask which.`);
    named.apply.delete(p);
    named.drop.delete(p);
  }
  const everything = order.map((id) => byId.get(id)).filter((p): p is PendingChange => !!p);
  const toDrop = drop.all ? everything.filter((p) => !named.apply.has(p)) : everything.filter((p) => named.drop.has(p));
  const toApply = apply.all ? everything.filter((p) => !named.drop.has(p) && !toDrop.includes(p)) : everything.filter((p) => named.apply.has(p));

  // A proposal made in this very message has not been heard by the player yet.
  const ready = inApplyOrder(toApply.filter((p) => p.turn < host.turn));
  for (const p of toApply) if (!ready.includes(p)) problems.push(`Item ${numberOf(p)} was proposed in this answer, so it waits for the player's next message.`);
  if (!ready.length && !toDrop.length) {
    throw new Error(
      (toApply.length ? `Nothing proposed before this message was chosen. Ask for a yes first, and decide when their next message gives it. ${problems.join(' ')}` : problems.join(' ') || 'Nothing was chosen.').trim(),
    );
  }

  const out: DecideResult = {};
  if (toDrop.length) {
    host.setPending(host.getPending().filter((p) => !toDrop.includes(p)));
    for (const p of toDrop) host.keep({ shelf: 'game', text: `Dropped: ${p.summary}` });
    out.dropped = toDrop.map((p) => p.summary);
  }

  if (ready.length) {
    host.setPending(host.getPending().filter((p) => !ready.includes(p)));
    const applied: string[] = [];
    const failed: string[] = [];
    const back: PendingChange[] = [];
    for (const p of ready) {
      try {
        await applyChange(p.change, host.date);
        applied.push(p.summary);
        host.keep({ shelf: 'game', text: p.summary });
      } catch (e) {
        failed.push(`${p.summary}: ${(e instanceof Error ? e.message : 'could not be saved').replace(/\.+$/, '')}. It is still waiting.`);
        back.push(p);
      }
    }
    if (back.length) {
      // Back where it was, so the list on screen does not reshuffle.
      const at = new Map(live.map((p, i) => [p.id, i]));
      const cur = host.getPending();
      const rank = (p: PendingChange, i: number) => at.get(p.id) ?? live.length + i;
      const merged = [...cur, ...back].map((p, i) => ({ p, r: rank(p, i) }));
      host.setPending(merged.sort((a, b) => a.r - b.r).map((x) => x.p));
    }
    out.applied = applied;
    if (failed.length) out.failed = failed;
  }
  if (problems.length) out.problems = problems;
  const left = host.getPending().filter((p) => order.includes(p.id));
  if (left.length) out.waiting = left.sort((a, b) => numberOf(a) - numberOf(b)).map((p) => `${numberOf(p)}. ${p.summary}`);
  return out;
}

/* ------------------------------------------------------------------ */
/* plan: the day's blocks and the promises                             */
/* ------------------------------------------------------------------ */

export const PLAN_AHEAD_DAYS = 14;

/** 'today', 'tomorrow' or a day key from today up to two weeks out. */
function planDateOf(v: unknown, today: string): string | string[] {
  const s = str(v, 10)?.toLowerCase() ?? 'today';
  const date = s === 'today' ? today : s === 'tomorrow' ? addDays(today, 1) : dateOf(s);
  if (!date) return [`The date is 'today', 'tomorrow' or YYYY-MM-DD; "${s}" is none of them.`];
  if (date < today) return [`${formatLongDate(date)} has already gone: a plan is for today or later.`];
  if (date > addDays(today, PLAN_AHEAD_DAYS)) return [`Plans go at most ${PLAN_AHEAD_DAYS} days ahead.`];
  return date;
}

function blockLine(b: Pick<PlanBlock, 'start' | 'end' | 'text'>): string {
  return `${b.start}-${b.end} ${b.text}`;
}

export interface PlanResult {
  date: string;
  /** The blocks now on that day, in order. */
  plan: string[];
  keptFromEarlier?: number;
  promises?: string[];
  overlaps?: string[];
  problems: string[];
}

export async function runPlan(host: VoiceHost, input: Raw): Promise<PlanResult> {
  const problems: string[] = [];
  const date = planDateOf(input.date, host.date);
  if (Array.isArray(date)) throw new Error(date[0]);
  const profile = await profileRepo.get();
  const rollover = profile?.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const rolloverClock = formatMinute(rollover * 60);
  // Clock times before the rollover are the tail of the game day, after midnight.
  const at = (clock: string) => dayMinute(parseTime(clock) ?? 0, rollover);
  const atEnd = (clock: string) => dayMinute(parseTime(clock) ?? 0, rollover, true);

  const fresh: Omit<PlanBlock, 'id'>[] = [];
  const seen = new Set<string>();
  for (const b of list(input.blocks)) {
    const text = str(b.text, 120);
    const start = str(b.start, 5);
    const end = str(b.end, 5);
    const s = start && /^\d{1,2}:\d{2}$/.test(start) ? parseTime(start) : undefined;
    const t = end && /^\d{1,2}:\d{2}$/.test(end) ? parseTime(end) : undefined;
    if (!text) {
      problems.push('A block needs text.');
      continue;
    }
    if (s === undefined || t === undefined) {
      problems.push(`"${text}" needs start and end as HH:MM, 24-hour (got ${String(b.start)} to ${String(b.end)}).`);
      continue;
    }
    if (s === t) {
      problems.push(`"${text}" starts and ends at ${start}: give it an end after its start.`);
      continue;
    }
    const block = { start: formatMinute(s), end: formatMinute(t), text, pillar: pillarOf(b.pillar) };
    if (at(block.start) >= atEnd(block.end)) {
      // After midnight and past the rollover is two game days; anything else simply ends before it starts.
      const crosses = at(block.start) >= 24 * 60 && atEnd(block.end) < 24 * 60;
      problems.push(
        crosses
          ? `"${text}" (${block.start}-${block.end}) runs past ${rolloverClock}, when the game day ends: end it by ${rolloverClock} and put the rest on the next day's plan.`
          : `"${text}" starts at ${start} but ends at ${end}: the start has to come first.`,
      );
      continue;
    }
    const key = `${block.start}|${block.end}|${text.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    fresh.push(block);
  }

  const promises: { text: string; pillar?: Pillar }[] = [];
  for (const p of list(input.promises)) {
    const text = str(p.text, 200);
    if (text) promises.push({ text, pillar: pillarOf(p.pillar) });
  }
  for (const s of strings(input.promises, 200)) promises.push({ text: s });
  if (!fresh.length && !promises.length) throw new Error(problems.length ? problems.join(' ') : 'No blocks and no promises were given.');

  const minute = date === host.date ? gameMinute(host.now, rollover) : -1;
  const out: PlanResult = { date, plan: [], problems };
  const keptPromises: string[] = [];
  let written: PlanBlock[] = [];

  await db.transaction('rw', db.dayLogs, async () => {
    const log = await dayLogRepo.ensure(date);
    const changes: Partial<DayLog> = {};
    if (fresh.length) {
      const old = log.plan ?? [];
      // Today: what has already ended stays as it was; everything after it is replaced.
      const past = old.filter((b) => atEnd(b.end) <= minute);
      const ahead = fresh.filter((b) => {
        if (atEnd(b.end) > minute) return true;
        problems.push(`${blockLine(b)} is already over, so it was left out.`);
        return false;
      });
      const reuse = new Map(old.map((b) => [`${b.start}|${b.end}|${b.text.toLowerCase()}`, b]));
      const next: PlanBlock[] = [
        ...past,
        ...ahead.map((b) => {
          const same = reuse.get(`${b.start}|${b.end}|${b.text.toLowerCase()}`);
          if (same && !past.includes(same)) return { ...same, pillar: b.pillar ?? same.pillar };
          const block: PlanBlock = { id: newId(), start: b.start, end: b.end, text: b.text };
          if (b.pillar) block.pillar = b.pillar;
          return block;
        }),
      ].sort((a, b) => at(a.start) - at(b.start) || atEnd(a.end) - atEnd(b.end));
      changes.plan = next;
      written = next;
      out.plan = next.map(blockLine);
      if (past.length) out.keptFromEarlier = past.length;
    }
    if (promises.length) {
      const have = new Set(log.quests.map((q) => plainName(q.text)));
      const added: Quest[] = [];
      for (const p of promises) {
        if (have.has(plainName(p.text))) {
          problems.push(`"${p.text}" is already on that day.`);
          continue;
        }
        have.add(plainName(p.text));
        added.push({ id: newId(), text: p.text, done: false, by: 'talk', ...(p.pillar ? { pillar: p.pillar } : {}) });
        keptPromises.push(p.text);
      }
      if (added.length) changes.quests = [...log.quests, ...added];
    }
    if (Object.keys(changes).length) await dayLogRepo.update(date, changes);
  });

  const when = date === host.date ? 'today' : date === addDays(host.date, 1) ? 'tomorrow' : formatLongDate(date);
  if (fresh.length && out.plan.length) {
    host.keep({ shelf: 'plan', text: `Plan for ${when}: ${out.plan.join(' · ')}` });
    // Classes, labs and anything with a clock time that day (a meeting, an exam) do not move: say which
    // blocks sit on top of one.
    const entries = await timetableRepo.list();
    const dated = await datedRepo.list({ from: date, to: date, open: true });
    const fixed = buildTimeline({ date, weekday: weekdayOf(date), entries, routines: [], dated }).filter(
      (b) => b.kind === 'class' || b.kind === 'lab' || b.kind === 'minor' || b.kind === 'dated',
    );
    const overlaps: string[] = [];
    for (const b of written) {
      const s = at(b.start);
      const t = atEnd(b.end);
      for (const c of fixed) {
        if (s < dayMinute(c.endMin, rollover, true) && dayMinute(c.startMin, rollover) < t) overlaps.push(`${blockLine(b)} sits on top of ${c.title} (${c.kind === 'dated' ? 'fixed that day' : c.kind}, ${c.start}-${c.end}).`);
      }
    }
    if (overlaps.length) out.overlaps = overlaps;
  }
  if (keptPromises.length) {
    out.promises = keptPromises;
    for (const p of keptPromises) host.keep({ shelf: 'plan', text: `Promise for ${when}: ${p}` });
  }
  if (!out.plan.length && !keptPromises.length) throw new Error(problems.join(' ') || 'Nothing was written.');
  return out;
}

/**
 * `plan` with what the parts add to it. The parts read their own fields first; the day plan itself is
 * written only when the call has blocks or promises, so a call that only files a date does not fail
 * for having no blocks.
 */
export async function runPlanWithParts(host: VoiceHost, input: Raw): Promise<PlanResult | (RunResult & { plan?: PlanResult })> {
  const parts = await runParts('plan', input, host);
  const also: RunResult = { kept: keepParts(host, parts.kept), problems: parts.problems };
  const touched = also.kept.length > 0 || also.problems.length > 0;
  const hasPlan = given(input.blocks) || given(input.promises);
  if (!touched && !hasPartFields('plan', input)) return runPlan(host, input);
  if (!hasPlan) return finish(also, 'Nothing was written.');
  try {
    return { ...also, plan: await runPlan(host, input) };
  } catch (e) {
    if (!also.kept.length) throw e;
    return { kept: also.kept, problems: [...also.problems, e instanceof Error ? e.message : 'The day plan was not written.'] };
  }
}

/* ------------------------------------------------------------------ */
/* The tools                                                           */
/* ------------------------------------------------------------------ */

const text = { type: 'string' };
const number = { type: 'number' };
const whole = { type: 'integer' };
const PILLAR_NAMES = PILLARS.map((p) => PILLAR_LABEL[p]);

const LOG_SCHEMA: SampleToolInputSchema = {
  type: 'object',
  properties: {
    numbers: {
      type: 'object',
      description: "Today's numbers and lines, only the ones they gave.",
      properties: {
        weightKg: number,
        sleepHours: number,
        mood: { type: 'integer', description: '1 to 5' },
        stress: { type: 'integer', description: '1 to 5' },
        screenMin: whole,
        waterL: number,
        steps: whole,
        workoutType: text,
        workoutMin: whole,
        caffeineCups: number,
        alcoholDrinks: number,
        deepWorkHours: number,
        urgesResisted: whole,
        scrollSessions: whole,
        phoneFreeEvening: { type: 'boolean' },
        feltLine: { type: 'string', description: 'How the day felt, in their words.' },
        topWin: text,
        gratitude: text,
      },
    },
    routines: { type: 'array', items: { type: 'object', properties: { name: text, done: { type: 'boolean' } }, required: ['name', 'done'] } },
    meals: {
      type: 'array',
      items: {
        type: 'object',
        properties: { name: text, slot: { type: 'string', enum: [...MEAL_SLOTS] }, count: number, grams: number, kcal: number, proteinG: number, carbsG: number, fatG: number, micros: { type: 'object' } },
        required: ['name'],
      },
    },
    notes: { type: 'array', items: text, description: 'Lines about what happened today, in their words.' },
    contacts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: text,
          kind: { type: 'string', enum: [...CONTACT_KINDS] },
          note: text,
        },
        required: ['name'],
      },
    },
    quests: { type: 'array', items: { type: 'object', properties: { text, done: { type: 'boolean' } }, required: ['text'] } },
    blocks: { type: 'array', items: { type: 'object', properties: { text, done: { type: 'boolean' } }, required: ['text'] } },
    day: { type: 'string', description: "An earlier day this whole call is about: 'yesterday' or YYYY-MM-DD. Today when left out." },
    ...partFields('log'),
  },
};

const REMEMBER_SCHEMA: SampleToolInputSchema = {
  type: 'object',
  properties: {
    facts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: [...WEB_NODE_TYPES] },
          label: { type: 'string', description: 'The thing the fact is about: a name of two or three words.' },
          fact: { type: 'string', description: 'One sentence.' },
        },
        required: ['type', 'label', 'fact'],
      },
    },
    links: { type: 'array', items: { type: 'object', properties: { from: text, to: text, relation: text, note: text }, required: ['from', 'to', 'relation'] } },
    overall: { type: 'string', description: 'Your read of where their life stands now, a few sentences.' },
    areas: {
      type: 'array',
      items: { type: 'object', properties: { area: { type: 'string', enum: [...AREA_IDS] }, state: text, next: text }, required: ['area'] },
      description: 'Most important first.',
    },
    picks: {
      type: 'array',
      items: {
        type: 'object',
        properties: { kind: { type: 'string', enum: [...GUIDE_PICK_KINDS] }, title: text, by: text, why: text, area: { type: 'string', enum: [...AREA_IDS] } },
        required: ['kind', 'title', 'why'],
      },
    },
    dropPicks: { type: 'array', items: text, description: 'Titles of picks to mark dismissed.' },
    ...partFields('remember'),
  },
};

const SHOW_SCHEMA: SampleToolInputSchema = {
  type: 'object',
  properties: { screen: { type: 'string', enum: Object.keys(SCREENS) }, pillar: { type: 'string', enum: PILLAR_NAMES } },
};

/*
 * The schemas stay loose and small (the host caps each at 4 KB); what every field means is written
 * once, in the console prompt (src/lib/prompt/console.ts, "How the tools work").
 */
const PROPOSE_SCHEMA: SampleToolInputSchema = {
  type: 'object',
  properties: {
    changes: {
      type: 'array',
      description: 'One item per change, in the order they should apply. Fields per kind: see the prompt.',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: [...CHANGE_KINDS] },
          id: text,
          name: text,
          newName: text,
          title: text,
          newTitle: text,
          goal: text,
          goalId: text,
          pillar: { type: 'string', enum: PILLAR_NAMES },
          area: { type: 'string', enum: [...AREA_IDS] },
          subStat: text,
          weight: whole,
          days: { type: 'array', items: whole },
          window: text,
          upside: text,
          cost: text,
          why: text,
          targetDate: text,
          dueDate: text,
          from: text,
          focus: text,
          done: { type: 'boolean' },
          page: text,
          tracker: text,
          status: { type: 'string', enum: ['done', 'paused'] },
          // The host refuses a schema that nests deeper than 8 levels, and these two sit five levels down
          // already. So they are named here and their fields are documented in the prompt.
          targets: { type: 'object', description: 'set_targets: any of kcal, proteinG, carbsG, fatG, waterL, steps, sleepHours, screenMin (numbers).' },
          entries: {
            type: 'array',
            items: { type: 'object' },
            description: 'set_timetable: one object per slot with day, start, end, title, and optionally kind, room, teacher, code.',
          },
          md: text,
          circle: text,
          closeness: whole,
          contactEveryDays: whole,
          wantCloser: { type: 'boolean' },
          level: number,
        },
        required: ['kind'],
      },
    },
  },
  required: ['changes'],
};

const DECIDE_SCHEMA: SampleToolInputSchema = {
  type: 'object',
  properties: {
    apply: { type: 'array', items: whole, description: 'Numbers to apply, as "Proposed, waiting for a yes" numbers them.' },
    drop: { type: 'array', items: whole, description: 'Numbers to drop.' },
    yes: { type: 'boolean', description: 'Without apply or drop: true applies all (or items), false drops them.' },
    items: { type: 'array', items: whole },
  },
};

const PLAN_SCHEMA: SampleToolInputSchema = {
  type: 'object',
  properties: {
    date: { type: 'string', description: "'today', 'tomorrow' or YYYY-MM-DD." },
    blocks: {
      type: 'array',
      items: { type: 'object', properties: { start: text, end: text, text, pillar: { type: 'string', enum: PILLAR_NAMES } }, required: ['start', 'end', 'text'] },
    },
    promises: { type: 'array', items: { type: 'object', properties: { text, pillar: { type: 'string', enum: PILLAR_NAMES } }, required: ['text'] } },
    ...partFields('plan'),
  },
  required: ['date'],
};

export const LOOK_WHATS: readonly string[] = ['day', 'days', 'person', 'goal', 'routine', 'area', 'search', 'origin', ...partLookKinds()];

const LOOK_SCHEMA: SampleToolInputSchema = {
  type: 'object',
  properties: {
    what: { type: 'string', enum: [...LOOK_WHATS] },
    date: text,
    from: text,
    to: text,
    name: text,
    query: text,
  },
  required: ['what'],
};

const NIGHT_SCHEMA: SampleToolInputSchema = { type: 'object', properties: {} };

/** Close today and queue the letter, unless tonight's letter is already in. */
export async function runSendNight(host: VoiceHost): Promise<string> {
  const log = await dayLogRepo.get(host.date);
  if (log?.briefMd) throw new Error("Tonight's letter is already in. Sending again would write over it: say so, and point to the Morning screen or the Campfire for a re-send.");
  // The session records the kept line when the letter really starts: a round cut short sends nothing.
  host.requestNight();
  return "Tonight's log will be sent once this answer is finished, and the letter written then.";
}

/**
 * The tools, most important first: a view that allows fewer gets the head of the list. Writing what
 * happened and planning the day come first, then changing the game and saying yes to it, then memory,
 * looking things up, moving the screen, and sending the night (which also has its own button).
 */
export function voiceTools(host: VoiceHost): SampleTool[] {
  return [
    {
      name: 'log',
      description:
        "Write what the player said about today (or, with day, an earlier day) into that day's log: numbers, routines done or not, meals (with your calorie and macro estimate), notes, contacts with people already listed, quests and promises done, plan blocks done. One call with everything. Returns what was kept and what was skipped and why." + partDescribe('log'),
      inputSchema: LOG_SCHEMA,
      execute: (input) => runLog(host, input),
    },
    {
      name: 'plan',
      description:
        "Write the plan for a day at once (no yes needed): time blocks, and promises the player made for that day. For today, blocks that already ended stay and the rest are replaced. Returns the day's plan as written, blocks that sit on a class, and anything skipped." + partDescribe('plan'),
      inputSchema: PLAN_SCHEMA,
      execute: (input) => runPlanWithParts(host, input),
    },
    {
      name: 'propose',
      description:
        'Propose changes to the game itself: routines and goals (each with its life area), milestones, targets, the weekly timetable, the State of Me, a fresh start, people, skills and sub-stats. Nothing changes until the player says yes. Returns the numbered proposals as the player sees them.',
      inputSchema: PROPOSE_SCHEMA,
      execute: (input) => runPropose(host, input),
    },
    {
      name: 'decide',
      description:
        'Apply and drop proposals by their numbers in one call (apply [1, 3], drop [2]), or all of them with yes: true or false. Numbers stay as the prompt listed them for the whole answer. Apply only what a later message of the player said yes to. Returns what was applied, dropped, failed and is still waiting.',
      inputSchema: DECIDE_SCHEMA,
      execute: (input) => runDecide(host, input),
    },
    {
      name: 'remember',
      description:
        "Keep lasting facts about the player's life in the mind web, and links between things in it, one short sentence per fact. Also your own read of their life, written at once: the overall read, each life area's state and next move, and your picks (books, supplements, training, study, earning, habits, tools), or picks to drop. Returns what was kept and what was refused." + partDescribe('remember'),
      inputSchema: REMEMBER_SCHEMA,
      execute: (input) => runRemember(host, input),
    },
    {
      name: 'look',
      description:
        'Read the game instead of guessing: one day in full, a range of days, a person, a goal, a routine over 30 days, a life area, a search through everything written, or the Origin Sheet. Read-only. Returns compact text.' + partDescribe('look'),
      inputSchema: LOOK_SCHEMA,
      execute: (input) => runLook(host, input),
    },
    {
      name: 'show',
      description: 'Open a screen of the app, or bring one pillar and its sub-stats into view on the console. Returns what is now on screen.',
      inputSchema: SHOW_SCHEMA,
      execute: (input) => runShow(host, input),
    },
    {
      name: 'send_night_log',
      description: "Close today and send the day's log for tonight's letter. The letter is written after your answer. Refused when tonight's letter is already in. Returns that it is queued.",
      inputSchema: NIGHT_SCHEMA,
      execute: () => runSendNight(host),
    },
  ];
}
