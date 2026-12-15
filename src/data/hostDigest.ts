/**
 * The digest: one small document beside the save, `data/users/<id>/digest`, that a scheduled Claude run
 * outside the page reads without reading the whole game: the scheduled run that sends the owner one push
 * a day, and Claude in another chat or behind Siri when he asks about his day (`src/features/more/siri.ts`).
 * The page keeps it current with no model call: built after a save round from what is in this browser,
 * and written only when its content (everything but `at`) differs from what this page last wrote or read
 * there. Never written on a timer by itself.
 *
 * Plain strings a person could read; each cut at 120 characters, each list capped, the whole document
 * under 4 KB (when over, `recent` loses its oldest days first). With `settings.excludeMoney`, bills and anything in the money area stay out, and amounts
 * are taken out of free text.
 */
import { isOpen } from '@/data/datedRepo';
import { cardRepo } from '@/data/cardRepo';
import { db } from '@/data/db';
import type { HostStore } from '@/data/hostSave';
import { pushRepo, summarise } from '@/data/pushRepo';
import { sumNutrition } from '@/lib/nutrition';
import { routineLogRepo, routineRepo, timetableRepo } from '@/data/repo';
import type { DatedItem, DayLog, Goal, Milestone, Routine } from '@/data/types';
import { withoutAmounts } from '@/features/upcoming/horizon';
import { dayShort, hoursOf, hoursText, lateWords } from '@/features/upcoming/when';
import { currentStage } from '@/features/programs/stages';
import { DEFAULT_ROLLOVER_HOUR, addDays, dayNumber, daysBetween, nowIso, todayKey, weekdayOf } from '@/lib/dates';
import { areaOf } from '@/lib/game/areas';
import { existedOn, isScheduled } from '@/lib/game/daily';
import { letterQuests, promisesIn } from '@/lib/game/quests';
import { sayDo } from '@/lib/game/sayDo';
import { TALK_NOTE_TITLE, parseTalk, parseTalkAll, unfiledJots } from '@/lib/prompt/talk';
import { buildTimeline } from '@/lib/schedule/schedule';
import { briefDigestLines } from '@/features/brief/build';
import { readBrief } from '@/features/brief/read';
import { readChecks } from '@/features/coach/read';
import { weekLine } from '@/features/week/build';
import { readWeek } from '@/features/week/read';

export interface HostDigest {
  /** ISO time this content was written. */
  at: string;
  /** The game day, 'YYYY-MM-DD'. */
  day: string;
  dayNo: number;
  name: string;
  late: string[];
  today: string[];
  routinesLeft: string[];
  doneToday: number;
  /** Names of today's routines already done. */
  done: string[];
  /** Today's timetable, plan blocks and routine windows in order: "18:00-19:00 Gym", a done one ends " (done)". */
  plan: string[];
  tomorrow: string[];
  /** What is dated in the six days after tomorrow: "Mon 30 Nov exam: OS mid-sem". */
  soon: string[];
  week: string;
  stage: string;
  kept: string;
  cardsDue: number;
  jots: number;
  /**
   * The most urgent lines of the briefing (`src/features/brief/build.ts`): late and due today, then the
   * next 7 days and exams in 14, "Send the invoice (2 days late)". At most 5. Optional: older digests lack it.
   */
  brief?: string[];
  /** Daily checks missed today ("weight", "progress photo"), from `src/features/coach/`. At most 5. Optional: older digests lack it. */
  missed?: string[];
  /** True when he turned on blunt mode: a missed check is called out plainly. Optional: older digests lack it. */
  blunt?: boolean;
  /** Daily checks missed yesterday ("weight", "progress photo"). At most 5. Optional: older digests lack it. */
  yesterdayMissed?: string[];
  /** Things he asked to be reminded of, or asked his assistant outside the page to do, in the next 7 days: 'YYYY-MM-DD HH:MM text'. */
  asks?: string[];
  /** What was pushed to his projects' repositories: "Carecay Suite: 9 commits Mon 14 Dec, 46 in 7 days". At most 3. Optional. */
  code?: string[];
  /**
   * What he has eaten today, from the portions logged: calories and macros (grams) so far, how many portions,
   * and his targets where he set them. Estimates, like the portions. Absent when nothing is logged today and
   * no target is set. Optional: older digests lack it.
   */
  food?: { kcal: number; protein: number; carbs: number; fat: number; portions: number; kcalTarget?: number; proteinTarget?: number; carbsTarget?: number; fatTarget?: number };
  /** The first timed thing today, "09:00-11:00 Deep work" or "09:30 exam: OS mid-sem"; empty when nothing is timed. Optional. */
  first?: string;
  /**
   * The last 7 days, yesterday first, one line each (at most 70 characters): "Mon 30 Nov: routines 5/7, 72.4 kg,
   * sleep 6.5 h, screen 130m, meals 3"; a number not logged is left out. Optional: older digests lack it.
   */
  recent?: string[];
  /** One line from the weekly review of the last full week: "Week of Mon 23 Nov: checks 41 of 63 hit, weight -0.3 kg on the week before". Optional. */
  weekLine?: string;
}

export type HostDigestContent = Omit<HostDigest, 'at'>;

export const DIGEST_DOC = 'digest';
export const DIGEST_TEXT_CHARS = 120;
export const DIGEST_MAX_BYTES = 4000;
/** A dated item that is a reminder, or a thing for the assistant outside the page to do. */
export const ASK_PREFIX = /^(remind(er)?|duet)\s*[:,-]\s*/i;

export const DIGEST_CAPS = { late: 5, today: 8, routinesLeft: 6, tomorrow: 6, done: 8, plan: 12, soon: 6, brief: 5, missed: 5, yesterdayMissed: 5, recent: 7, asks: 6, code: 3 } as const;
/** The longest a line of `recent` may be. */
export const RECENT_CHARS = 70;
/** How far ahead `soon` looks, counted from today. */
const SOON_DAYS = 7;
/** How far back an undone promise still counts as late (as on the coming-up tile). */
const PROMISE_LATE_DAYS = 14;
/** How far back unfiled jots are carried into a new day (as in the console). */
const CARRY_DAYS = 3;

function cut(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length <= DIGEST_TEXT_CHARS ? t : `${t.slice(0, DIGEST_TEXT_CHARS - 1).trimEnd()}…`;
}

const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

/** Longest lists lose their last lines first until the document fits. */
export function fitDigest(d: HostDigest): HostDigest {
  // `recent` goes first, oldest day first (it is kept yesterday first).
  while (bytes(d) > DIGEST_MAX_BYTES && d.recent?.length) d.recent.pop();
  const lists = ['today', 'tomorrow', 'late', 'routinesLeft', 'plan', 'soon', 'done', 'brief', 'missed', 'yesterdayMissed', 'asks', 'code'] as const;
  const len = (k: (typeof lists)[number]) => d[k]?.length ?? 0;
  while (bytes(d) > DIGEST_MAX_BYTES) {
    const longest = [...lists].sort((a, b) => len(b) - len(a))[0]!;
    if (!len(longest)) break;
    d[longest]!.pop();
  }
  return d;
}

/** "exam: OS mid-sem" */
function itemText(i: DatedItem, money: boolean): string {
  return `${i.kind}: ${money ? i.text : withoutAmounts(i.text)}`;
}

function talkJots(note: { text: string } | undefined): { unfiled: number; answered: boolean } {
  if (!note) return { unfiled: 0, answered: false };
  return { unfiled: unfiledJots(parseTalk(note.text)).length, answered: parseTalkAll(note.text).some((t) => t.who === 'gm') };
}

/**
 * The digest of the game in this browser for the game day of `now`, or undefined when there is no game.
 * A few indexed reads; no model call.
 */
export async function buildDigest(now: Date = new Date()): Promise<HostDigest | undefined> {
  const profile = await db.profile.get('me');
  if (!profile) return undefined;
  const rollover = profile.settings?.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const money = !profile.settings?.excludeMoney;
  const today = todayKey(rollover, now);
  const tomorrow = addDays(today, 1);
  const freshDay = profile.freshStartAt ? profile.freshStartAt.slice(0, 10) : '';

  const [dated, logs, routines, routineLogs, due, notes, goals, milestones, timetable] = await Promise.all([
    db.dated.toArray(),
    db.dayLogs.where('date').between(addDays(today, -PROMISE_LATE_DAYS), today, true, true).toArray(),
    routineRepo.listActive(),
    routineLogRepo.forDate(today),
    cardRepo.due(today),
    db.notes.where('date').between(addDays(today, -CARRY_DAYS), today, true, true).toArray(),
    db.goals.toArray(),
    db.milestones.toArray(),
    timetableRepo.list(),
  ]);

  const allowed = (i: DatedItem) => money || (i.kind !== 'bill' && i.area !== 'money');
  const open = dated.filter((i) => isOpen(i) && allowed(i)).sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '99:99').localeCompare(b.time ?? '99:99') || a.createdAt.localeCompare(b.createdAt));
  const text = (s: string) => (money ? s : withoutAmounts(s));

  // Late: dated items, then promises of the last two weeks not kept (a fresh start lets go of older ones).
  const late: string[] = open.filter((i) => i.date < today).map((i) => `${itemText(i, money)} (${lateWords(daysBetween(i.date, today))})`);
  const byDate = [...logs].sort((a, b) => a.date.localeCompare(b.date));
  for (const log of byDate) {
    if (log.date >= today || log.date < freshDay) continue;
    for (const q of promisesIn(log.quests ?? [])) if (!q.done) late.push(`promised: ${text(q.text)} (${lateWords(daysBetween(log.date, today))})`);
  }

  // Today: timed items first (time first), then untimed, then today's promises and the letter's quests.
  const todayItems = open.filter((i) => i.date === today);
  const todayLines = [...todayItems.filter((i) => i.time).map((i) => `${i.time} ${itemText(i, money)}`), ...todayItems.filter((i) => !i.time).map((i) => itemText(i, money))];
  const todayLog = byDate.find((l) => l.date === today);
  for (const q of promisesIn(todayLog?.quests ?? [])) if (!q.done) todayLines.push(`promised: ${text(q.text)}`);
  const brief = [...byDate].reverse().find((l) => !!l.briefMd);
  if (brief && addDays(brief.date, 1) === today) {
    const written = brief.repliedAt ?? brief.updatedAt;
    if (!(profile.freshStartAt && written < profile.freshStartAt)) {
      for (const q of letterQuests(brief.quests ?? [])) if (!q.done) todayLines.push(`quest: ${text(q.text)}`);
    }
  }

  const tomorrowItems = open.filter((i) => i.date === tomorrow);
  const tomorrowLines = [...tomorrowItems.filter((i) => i.time).map((i) => `${i.time} ${itemText(i, money)}`), ...tomorrowItems.filter((i) => !i.time).map((i) => itemText(i, money))];
  const soonLines = open.filter((i) => i.date > tomorrow && i.date <= addDays(today, SOON_DAYS)).map((i) => `${dayShort(i.date)} ${i.time ? `${i.time} ` : ''}${itemText(i, money)}`);

  // Reminders and asks for the assistant outside the page: dated items he had filed as "Remind: ..." (or "Duet: ...").
  const askLines = open
    .filter((i) => i.date >= today && i.date <= addDays(today, SOON_DAYS) && ASK_PREFIX.test(i.text) && (money || (i.kind !== 'bill' && i.area !== 'money')))
    .sort((a, b) => `${a.date} ${a.time ?? '99'}`.localeCompare(`${b.date} ${b.time ?? '99'}`))
    .map((i) => `${i.date}${i.time ? ` ${i.time}` : ''} ${text(i.text.replace(ASK_PREFIX, ''))}`);

  // What was pushed to his projects' repositories in the last 7 days, the most recent push first.
  const pushed = await pushRepo.between(addDays(today, -6), today);
  const projectNames = new Map((await db.projects.toArray()).map((p) => [p.id, p.name]));
  const codeLines = [...new Set(pushed.map((p) => p.projectId))]
    .map((id) => ({ id, sum: summarise(pushed.filter((p) => p.projectId === id), today) }))
    .filter((x) => x.sum.last)
    .sort((a, b) => b.sum.last!.date.localeCompare(a.sum.last!.date))
    .map((x) => `${text(projectNames.get(x.id) ?? x.sum.last!.repo)}: ${x.sum.last!.commits} ${x.sum.last!.commits === 1 ? 'commit' : 'commits'} ${dayShort(x.sum.last!.date)}, ${x.sum.week} in 7 days`);

  // Today's food: what the logged portions add up to, and his targets.
  const eaten = await db.meals.where('date').equals(today).toArray();
  const sum = sumNutrition(eaten.map((m) => m.nutrition)).total;
  const targets = profile.settings?.targets;
  const target = (n: number | undefined) => (typeof n === 'number' && n > 0 ? Math.round(n) : undefined);
  const foodTargets = { kcalTarget: target(targets?.kcal), proteinTarget: target(targets?.proteinG), carbsTarget: target(targets?.carbsG), fatTarget: target(targets?.fatG) };
  const hasTarget = Object.values(foodTargets).some((v) => v !== undefined);
  const food: HostDigest['food'] =
    eaten.length || hasTarget
      ? {
          kcal: Math.round(sum.kcal ?? 0),
          protein: Math.round(sum.proteinG ?? 0),
          carbs: Math.round(sum.carbsG ?? 0),
          fat: Math.round(sum.fatG ?? 0),
          portions: eaten.length,
          ...Object.fromEntries(Object.entries(foodTargets).filter(([, v]) => v !== undefined)),
        }
      : undefined;

  // Routines scheduled today, as the Today tile counts them.
  const weekday = weekdayOf(today);
  const doneIds = new Set(routineLogs.filter((l) => l.done).map((l) => l.routineId));
  const scheduled = routines.filter((r: Routine) => isScheduled(r, weekday));
  const shownRoutine = (r: Routine) => money || areaOf(r) !== 'money';
  const routinesLeft = scheduled.filter((r) => !doneIds.has(r.id) && shownRoutine(r)).map((r) => text(r.name));
  const doneToday = scheduled.filter((r) => doneIds.has(r.id)).length;
  const done = scheduled.filter((r) => doneIds.has(r.id) && shownRoutine(r)).map((r) => text(r.name));

  // The day's clock: timetable, plan blocks and routine windows. Timed dated items are in `today` already.
  const planLines = buildTimeline({ date: today, weekday, entries: timetable, routines: routines.filter(shownRoutine), plan: todayLog?.plan ?? [] })
    .filter((b) => b.kind !== 'break')
    .map((b) => {
      const isDone = b.kind === 'plan' ? b.done === true : b.kind === 'routine' && doneIds.has(b.id.slice('routine:'.length));
      return `${b.start}-${b.end} ${text(b.title)}${isDone ? ' (done)' : ''}`;
    });

  const weekHours = hoursOf(open.filter((i) => i.date <= addDays(today, 6)));
  const week = weekHours ? `${hoursText(weekHours)} of work due in the next 7 days` : '';

  const s = sayDo(logs as Pick<DayLog, 'date' | 'quests'>[], today);
  const kept = s.week.made ? `kept ${s.week.kept} of ${s.week.made} promises this week` : '';

  // Jots: unfiled lines today, and earlier days' ones carried until Claude answers today.
  const isTalk = (n: { kind: string; text: string }) => n.kind === 'rant' && n.text.startsWith(TALK_NOTE_TITLE);
  const todayTalk = talkJots(notes.find((n) => n.date === today && isTalk(n)));
  let jots = todayTalk.unfiled;
  if (!todayTalk.answered) {
    for (let i = 1; i <= CARRY_DAYS; i++) {
      const t = talkJots(notes.find((n) => n.date === addDays(today, -i) && isTalk(n)));
      jots += t.unfiled;
      if (t.answered) break;
    }
  }

  const briefLines = briefDigestLines((await readBrief(now)) ?? [], DIGEST_CAPS.brief);
  const missed = (await readChecks(today, now, rollover)).filter((c) => c.state === 'missed').map((c) => c.label.toLowerCase());
  const began = profile.startedAt ? todayKey(rollover, new Date(profile.startedAt)) : '';
  const yesterdayMissed = began > addDays(today, -1) ? [] : (await readChecks(addDays(today, -1), now, rollover)).filter((c) => c.state === 'missed').map((c) => c.label.toLowerCase());
  const timed = [...todayItems.filter((i) => i.time).map((i) => `${i.time} ${itemText(i, money)}`), ...planLines].sort((a, b) => a.slice(0, 5).localeCompare(b.slice(0, 5)));
  const recent = await recentLines(today, rollover, routines, logs, began);
  const review = await readWeek(undefined, now);
  const weekReview = review ? weekLine(review) : '';

  return fitDigest({
    at: nowIso(),
    day: today,
    dayNo: profile.startedAt ? dayNumber(profile.startedAt, rollover, now) : 0,
    name: cut(profile.displayName ?? ''),
    late: late.slice(0, DIGEST_CAPS.late).map(cut),
    today: todayLines.slice(0, DIGEST_CAPS.today).map(cut),
    routinesLeft: routinesLeft.slice(0, DIGEST_CAPS.routinesLeft).map(cut),
    doneToday,
    done: done.slice(0, DIGEST_CAPS.done).map(cut),
    plan: planLines.slice(0, DIGEST_CAPS.plan).map(cut),
    tomorrow: tomorrowLines.slice(0, DIGEST_CAPS.tomorrow).map(cut),
    soon: soonLines.slice(0, DIGEST_CAPS.soon).map(cut),
    week: cut(week),
    stage: cut(stageLine(goals, milestones, today, money)),
    kept,
    cardsDue: due.length,
    jots,
    brief: briefLines.map(cut),
    missed: missed.slice(0, DIGEST_CAPS.missed).map(cut),
    blunt: profile.settings?.blunt === true,
    yesterdayMissed: yesterdayMissed.slice(0, DIGEST_CAPS.yesterdayMissed).map(cut),
    asks: askLines.slice(0, DIGEST_CAPS.asks).map(cut),
    code: codeLines.slice(0, DIGEST_CAPS.code).map(cut),
    ...(food ? { food } : {}),
    first: cut(timed[0] ?? ''),
    recent,
    weekLine: cut(weekReview),
  });
}

/** "Mon 30 Nov: routines 5/7, 72.4 kg, sleep 6.5 h, screen 130m, meals 3": parts that do not fit are left off the end. */
export function recentLine(date: string, d: { done: number; of: number; weightKg?: number; sleepHours?: number; screenMin?: number; meals: number }): string {
  const one = (n: number) => String(Math.round(n * 10) / 10);
  const parts = [
    d.of ? `routines ${d.done}/${d.of}` : '',
    typeof d.weightKg === 'number' ? `${one(d.weightKg)} kg` : '',
    typeof d.sleepHours === 'number' ? `sleep ${one(d.sleepHours)} h` : '',
    typeof d.screenMin === 'number' ? `screen ${Math.round(d.screenMin)}m` : '',
    d.meals ? `meals ${d.meals}` : '',
  ].filter(Boolean);
  const line = () => `${dayShort(date)}: ${parts.length ? parts.join(', ') : 'nothing logged'}`;
  while (line().length > RECENT_CHARS && parts.length > 1) parts.pop();
  return line().slice(0, RECENT_CHARS);
}

/** The last 7 days, yesterday first. Numbers only: no names, no money. */
async function recentLines(today: string, rollover: number, routines: readonly Routine[], logs: readonly DayLog[], began: string): Promise<string[]> {
  const from = addDays(today, -DIGEST_CAPS.recent);
  const to = addDays(today, -1);
  const [rLogs, meals] = await Promise.all([db.routineLogs.where('date').between(from, to, true, true).toArray(), db.meals.where('date').between(from, to, true, true).toArray()]);
  const out: string[] = [];
  for (let k = 1; k <= DIGEST_CAPS.recent; k++) {
    const date = addDays(today, -k);
    if (date < began) break;
    const doneIds = new Set(rLogs.filter((l) => l.date === date && l.done).map((l) => l.routineId));
    const scheduled = routines.filter((r) => isScheduled(r, weekdayOf(date)) && existedOn(r, date, rollover, rLogs.filter((l) => l.routineId === r.id).map((l) => l.date).sort()[0]));
    const log = logs.find((l) => l.date === date);
    out.push(
      recentLine(date, {
        done: scheduled.filter((r) => doneIds.has(r.id)).length,
        of: scheduled.length,
        weightKg: log?.weightKg,
        sleepHours: log?.sleepHours,
        screenMin: log?.screenMin,
        meals: meals.filter((m) => m.date === date).length,
      }),
    );
  }
  return out;
}

/** "Invoicing module: stage 3 of 3, Send and track, 5 days left": the running stage that ends soonest. */
export function stageLine(goals: readonly Goal[], milestones: readonly Milestone[], today: string, money = true): string {
  let best: { line: string; end: string } | undefined;
  for (const g of goals) {
    if (g.status !== 'active') continue;
    if (!money && areaOf(g) === 'money') continue;
    const cur = currentStage(
      milestones.filter((m) => m.goalId === g.id),
      today,
    );
    if (!cur || cur.state !== 'running') continue;
    const end = cur.stage.dueDate ?? '9999-12-31';
    const left = cur.stage.dueDate ? daysBetween(today, cur.stage.dueDate) : undefined;
    const leftText = left === undefined ? '' : left === 0 ? ', ends today' : `, ${left} day${left === 1 ? '' : 's'} left`;
    const name = cur.stage.title.trim() || cur.stage.focus?.trim() || '';
    const line = `${g.title}: stage ${cur.n} of ${cur.of}${name ? `, ${money ? name : withoutAmounts(name)}` : ''}${leftText}`;
    if (!best || end < best.end) best = { line, end };
  }
  return best?.line ?? '';
}

/* ------------------------------ the store ------------------------------ */

/** Every field of the content, in a fixed order. The text for Siri and other chats names them (`siri.ts`). */
export const DIGEST_KEYS: readonly (keyof HostDigestContent)[] = ['day', 'dayNo', 'name', 'late', 'today', 'routinesLeft', 'doneToday', 'done', 'plan', 'tomorrow', 'soon', 'week', 'stage', 'kept', 'cardsDue', 'jots', 'brief', 'missed', 'blunt', 'yesterdayMissed', 'first', 'recent', 'weekLine', 'asks', 'code', 'food'];

/** The content of a digest, in a fixed order, for comparing (`at` left out). */
export function digestKey(d: Record<string, unknown> | undefined): string {
  if (!d) return '';
  return JSON.stringify(DIGEST_KEYS.map((k) => d[k] ?? null));
}

/** What this page last wrote or read at the digest, per player. */
let last: { user: string; key: string } | null = null;
let running: Promise<boolean> | null = null;
let again = false;

/** For tests: forget what this page last wrote or read. */
export function forgetHostDigest(): void {
  last = null;
  running = null;
  again = false;
}

async function syncOnce(store: HostStore, build: () => Promise<HostDigest | undefined>): Promise<boolean> {
  const digest = await build();
  if (!digest) return false;
  const key = digestKey(digest as unknown as Record<string, unknown>);
  if (last && last.user === store.userId && last.key === key) return false;
  const doc = store.db.doc(`data/users/${store.userId}/${DIGEST_DOC}`);
  // Another device may have written the same content already: read before writing.
  const there = await doc.get();
  if (there.exists && digestKey(there.data()) === key) {
    last = { user: store.userId, key };
    return false;
  }
  await doc.set({ ...digest, at: nowIso() });
  last = { user: store.userId, key };
  return true;
}

/**
 * Brings the digest in the store up to date with this browser's game. Writes only when the content
 * changed; calls while one runs make one more after it. Resolves true when it wrote.
 */
export function hostSyncDigest(store: HostStore, build: () => Promise<HostDigest | undefined> = () => buildDigest()): Promise<boolean> {
  if (running) {
    again = true;
    return running;
  }
  const go = async (): Promise<boolean> => {
    let wrote = false;
    try {
      do {
        again = false;
        wrote = (await syncOnce(store, build)) || wrote;
      } while (again);
    } finally {
      running = null;
    }
    return wrote;
  };
  running = go();
  return running;
}
