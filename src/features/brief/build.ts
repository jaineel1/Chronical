/**
 * The briefing: what he reads first thing in the morning and before bed, built only from what is stored.
 * Pure: `queries.ts` reads the rows, this orders them into sections of at most five lines, and drops the
 * empty ones. The screen, the `look` kind `brief` and the digest's `brief` field all come from here, so
 * they never disagree. No model call.
 */
import { byWhen, isOpen } from '@/data/datedRepo';
import type { Checkin, DatedItem, DayLog, Meal, Person, Routine, RoutineLog, Settings, StudySubject, Todo } from '@/data/types';
import { withoutAmounts } from '@/features/upcoming/horizon';
import { lateWords } from '@/features/upcoming/when';
import { addDays, daysBetween, weekKey, weekdayOf } from '@/lib/dates';
import { areaOf } from '@/lib/game/areas';
import { existedOn, isScheduled } from '@/lib/game/daily';
import { promisesIn } from '@/lib/game/quests';
import { sayDo } from '@/lib/game/sayDo';
import { streakFromLogs } from '@/lib/game/streaks';
import { sumNutrition } from '@/lib/nutrition';
import type { TimelineBlock } from '@/lib/schedule/schedule';

/** Lines one section shows, at most. */
export const BRIEF_LINES = 5;
/** How far ahead dated items count as coming up, and exams. */
export const COMING_DAYS = 7;
export const EXAM_DAYS = 14;
/** How far back an undone promise still counts as late (as in the digest). */
export const PROMISE_LATE_DAYS = 14;
/** Family and friends with no usual gap of their own are due after this many days. */
export const DEFAULT_GAP_DAYS = 21;
/** People shown at most. */
export const PEOPLE_MAX = 3;

export type BriefSectionId = 'today' | 'due' | 'coming' | 'yesterday' | 'people' | 'week';

export type BriefTone = 'plain' | 'time' | 'late';

/** What a tick on the screen writes. */
export type BriefTick = { kind: 'dated'; id: string } | { kind: 'quest'; date: string; id: string } | { kind: 'routine'; id: string; date: string };

export interface BriefLine {
  key: string;
  text: string;
  /** The short "when" beside it: "09:00", "2 days late", "in 4 days". */
  pill?: string;
  tone?: BriefTone;
  tick?: BriefTick;
}

export interface BriefSection {
  id: BriefSectionId;
  title: string;
  lines: BriefLine[];
  /** Lines left out past the cap. */
  more: number;
}

export interface BriefInput {
  today: string;
  /** Minutes into the game day now (`gameMinute`); blocks that ended before it are left out. */
  minute: number;
  rolloverHour: number;
  /** False when `settings.excludeMoney`: bills and the money area stay out, amounts are taken out of text. */
  money: boolean;
  /** Day key of a fresh start: promises before it are let go. */
  freshDay?: string;
  /** Today's timetable, routine windows and plan blocks (`buildTimeline`, no dated items). */
  timeline: readonly TimelineBlock[];
  /** Active routines. */
  routines: readonly Routine[];
  /** Routine logs of the last weeks, up to today. */
  routineLogs: readonly RoutineLog[];
  /** Every dated item. */
  dated: readonly DatedItem[];
  /** Day logs of the last two weeks, up to today. */
  logs: readonly Pick<DayLog, 'date' | 'quests'>[];
  todos: readonly Todo[];
  subjects: readonly StudySubject[];
  /** Yesterday's meals. */
  meals: readonly Pick<Meal, 'nutrition'>[];
  targets?: Settings['targets'];
  /** Yesterday's check-ins. */
  checkins: readonly Pick<Checkin, 'at' | 'mood'>[];
  people: readonly Person[];
  /** The Drive backup reminder ("Backup is 9 days old"), when it is on and the copy is old. Optional. */
  backupNote?: string;
  /** Daily checks missed yesterday, lower case (`src/features/coach/`). Optional. */
  yesterdayMissed?: readonly string[];
}

const numberFormat = new Intl.NumberFormat('en-IN');
const n0 = (v: number) => numberFormat.format(Math.round(v));

/** "today", "tomorrow", "in 4 days". */
export function daysLeftWords(days: number): string {
  if (days <= 0) return 'today';
  if (days === 1) return 'tomorrow';
  return `in ${days} days`;
}

function section(id: BriefSectionId, title: string, lines: BriefLine[]): BriefSection {
  return { id, title, lines: lines.slice(0, BRIEF_LINES), more: Math.max(0, lines.length - BRIEF_LINES) };
}

const pillOf = (time: string | undefined) => (time ? time : undefined);

/** Section 1: what is still on the clock today, then routines not done yet. */
function todaySection(i: BriefInput, text: (s: string) => string, shownRoutine: (r: Routine) => boolean): BriefSection {
  const doneIds = new Set(i.routineLogs.filter((l) => l.date === i.today && l.done).map((l) => l.routineId));
  const blocks: BriefLine[] = i.timeline
    .filter((b) => b.kind !== 'break' && b.kind !== 'routine' && b.endMin > i.minute && !(b.kind === 'plan' && b.done))
    .map((b) => ({ key: b.id, text: text(b.title), pill: `${b.start}-${b.end}`, tone: 'time' as const }));
  const weekday = weekdayOf(i.today);
  const left: BriefLine[] = i.routines
    .filter((r) => isScheduled(r, weekday) && !doneIds.has(r.id) && shownRoutine(r))
    .sort((a, b) => (a.window ?? '99:99').localeCompare(b.window ?? '99:99') || a.sortOrder - b.sortOrder)
    .map((r) => ({ key: `routine:${r.id}`, text: text(r.name), pill: pillOf(r.window?.split('-')[0]), tone: r.window ? ('time' as const) : ('plain' as const), tick: { kind: 'routine', id: r.id, date: i.today } }));
  return section('today', 'Today', [...blocks, ...left]);
}

/** Section 2: late dated items, to-dos and promises, oldest first, then what is due today. */
function dueSection(i: BriefInput, open: readonly DatedItem[], text: (s: string) => string): BriefSection {
  const late: (BriefLine & { date: string })[] = [];
  const today: (BriefLine & { order: string })[] = [];

  for (const d of open) {
    if (d.date < i.today) late.push({ key: `dated:${d.id}`, date: d.date, text: text(d.text), pill: lateWords(daysBetween(d.date, i.today)), tone: 'late', tick: { kind: 'dated', id: d.id } });
    else if (d.date === i.today) today.push({ key: `dated:${d.id}`, order: d.time ?? '98:00', text: text(d.text), pill: d.time ?? 'today', tone: d.time ? 'time' : 'plain', tick: { kind: 'dated', id: d.id } });
  }
  for (const t of i.todos) {
    if (t.doneAt || !t.due || t.due > i.today) continue;
    const line = { key: `todo:${t.id}`, text: text(t.text) };
    if (t.due < i.today) late.push({ ...line, date: t.due, pill: lateWords(daysBetween(t.due, i.today)), tone: 'late' });
    else today.push({ ...line, order: `99:0${Math.min(9, Math.max(1, t.priority ?? 2))}`, pill: 'due today', tone: 'plain' });
  }
  for (const s of examsAhead(i, open)) {
    if (s.examDate === i.today) today.push({ key: `exam:${s.id}`, order: s.examTime ?? '98:00', text: `Exam: ${s.name}`, pill: s.examTime ?? 'today', tone: s.examTime ? 'time' : 'plain' });
  }
  const freshDay = i.freshDay ?? '';
  for (const log of i.logs) {
    if (log.date > i.today || log.date < addDays(i.today, -PROMISE_LATE_DAYS) || log.date < freshDay) continue;
    for (const q of promisesIn(log.quests ?? [])) {
      if (q.done) continue;
      const line = { key: `quest:${log.date}:${q.id}`, text: `Promised: ${text(q.text)}`, tick: { kind: 'quest' as const, date: log.date, id: q.id } };
      if (log.date < i.today) late.push({ ...line, date: log.date, pill: lateWords(daysBetween(log.date, i.today)), tone: 'late' });
      else today.push({ ...line, order: '99:50', pill: 'today', tone: 'plain' });
    }
  }
  const strip = <T extends BriefLine>({ key, text: t, pill, tone, tick }: T): BriefLine => ({ key, text: t, pill, tone, ...(tick ? { tick } : {}) });
  late.sort((a, b) => a.date.localeCompare(b.date));
  today.sort((a, b) => a.order.localeCompare(b.order));
  const backup: BriefLine[] = i.backupNote ? [{ key: 'backup-drive', text: i.backupNote, tone: 'late' }] : [];
  return section('due', 'Late and due today', [...late.map(strip), ...today.map(strip), ...backup]);
}

/** Section 3: dated items in the next 7 days and exams in the next 14, soonest first, with days left. */
function comingSection(i: BriefInput, open: readonly DatedItem[], text: (s: string) => string): BriefSection {
  const rows: (BriefLine & { date: string; time: string })[] = [];
  const until = addDays(i.today, COMING_DAYS);
  for (const d of open) {
    if (d.date <= i.today || d.date > until) continue;
    rows.push({ key: `dated:${d.id}`, date: d.date, time: d.time ?? '99:99', text: text(d.text), pill: daysLeftWords(daysBetween(i.today, d.date)), tone: 'plain', tick: { kind: 'dated', id: d.id } });
  }
  for (const s of examsAhead(i, open)) {
    if (s.examDate! <= i.today) continue;
    rows.push({ key: `exam:${s.id}`, date: s.examDate!, time: s.examTime ?? '99:99', text: `Exam: ${s.name}`, pill: daysLeftWords(daysBetween(i.today, s.examDate!)), tone: 'plain' });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  return section(
    'coming',
    'Coming up',
    rows.map(({ key, text: t, pill, tone, tick }) => ({ key, text: t, pill, tone, ...(tick ? { tick } : {}) })),
  );
}

/** Subjects with an exam from today to 14 days out, not archived, and not already a dated item that day. */
function examsAhead(i: BriefInput, open: readonly DatedItem[]): StudySubject[] {
  const until = addDays(i.today, EXAM_DAYS);
  return i.subjects.filter((s) => {
    if (s.archivedAt || !s.examDate || s.examDate < i.today || s.examDate > until) return false;
    const name = s.name.trim().toLowerCase();
    const code = s.code?.trim().toLowerCase();
    return !open.some((d) => d.date === s.examDate && d.kind === 'exam' && (d.text.toLowerCase().includes(name) || (!!code && d.text.toLowerCase().includes(code))));
  });
}

/** Section 4: routines done of scheduled, food against targets, the last check-in's mood. */
function yesterdaySection(i: BriefInput, text: (s: string) => string, shownRoutine: (r: Routine) => boolean): BriefSection {
  const y = addDays(i.today, -1);
  const lines: BriefLine[] = [];
  const weekday = weekdayOf(y);
  const yLogs = i.routineLogs.filter((l) => l.date === y);
  const scheduled = i.routines.filter((r) => shownRoutine(r) && isScheduled(r, weekday) && existedOn(r, y, i.rolloverHour, earliestLog(i.routineLogs, r.id)));
  if (scheduled.length) {
    const done = new Set(yLogs.filter((l) => l.done).map((l) => l.routineId));
    const kept = scheduled.filter((r) => done.has(r.id)).length;
    lines.push({ key: 'routines', text: `Routines: ${kept} of ${scheduled.length} done` });
    const missed = scheduled.filter((r) => !done.has(r.id)).map((r) => text(r.name));
    if (missed.length) lines.push({ key: 'missed', text: `Missed: ${missed.slice(0, 4).join(', ')}${missed.length > 4 ? ` and ${missed.length - 4} more` : ''}` });
  }
  if (i.meals.length) {
    const { total } = sumNutrition(i.meals.map((m) => m.nutrition));
    const parts: string[] = [];
    const t = i.targets ?? {};
    if (typeof total.kcal === 'number') parts.push(t.kcal ? `${n0(total.kcal)} of ${n0(t.kcal)} kcal` : `${n0(total.kcal)} kcal`);
    if (typeof total.proteinG === 'number') parts.push(t.proteinG ? `${n0(total.proteinG)} of ${n0(t.proteinG)} g protein` : `${n0(total.proteinG)} g protein`);
    const meals = `${i.meals.length} ${i.meals.length === 1 ? 'meal' : 'meals'}`;
    lines.push({ key: 'food', text: parts.length ? `Food: ${parts.join(', ')}` : `Food: ${meals} logged, no numbers yet` });
  }
  if (i.yesterdayMissed?.length) {
    const m = i.yesterdayMissed;
    lines.push({ key: 'checks', text: `Checks missed: ${m.slice(0, 4).join(', ')}${m.length > 4 ? ` and ${m.length - 4} more` : ''}` });
  }
  const last = [...i.checkins].sort((a, b) => a.at.localeCompare(b.at)).pop();
  if (last) lines.push({ key: 'mood', text: `Mood ${last.mood} of 5` });
  return section('yesterday', 'Yesterday', lines);
}

function earliestLog(logs: readonly RoutineLog[], routineId: string): string | undefined {
  let min: string | undefined;
  for (const l of logs) if (l.routineId === routineId && (!min || l.date < min)) min = l.date;
  return min;
}

/** A day key from a day key or an ISO time. */
function dayOf(v: string | undefined): string | undefined {
  if (!v) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return undefined;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** His usual gap for a person: their own, else 21 days for family and friends, else none. */
export function usualGap(p: Pick<Person, 'circle' | 'contactEveryDays'>): number | undefined {
  if (p.contactEveryDays > 0) return p.contactEveryDays;
  return p.circle === 'family' || p.circle === 'close' || p.circle === 'partner' ? DEFAULT_GAP_DAYS : undefined;
}

/** Section 5: up to three people quiet for longer than their usual gap, the most overdue first. */
function peopleSection(i: BriefInput): BriefSection {
  const rows = i.people
    .map((p) => {
      const last = dayOf(p.lastContact);
      const gap = usualGap(p);
      if (!last || gap === undefined) return undefined;
      const quiet = daysBetween(last, i.today);
      return quiet > gap ? { p, quiet, gap, over: quiet - gap } : undefined;
    })
    .filter((x): x is { p: Person; quiet: number; gap: number; over: number } => !!x)
    .sort((a, b) => b.over - a.over || Number(b.p.wantCloser) - Number(a.p.wantCloser) || b.p.closeness - a.p.closeness)
    .slice(0, PEOPLE_MAX);
  return section(
    'people',
    'People',
    rows.map((r) => ({ key: `person:${r.p.id}`, text: r.p.name, pill: `${r.quiet} days, usually ${r.gap}`, tone: 'plain' })),
  );
}

/** Section 6: promises kept this week, and streaks one more miss would break. */
function weekSection(i: BriefInput, text: (s: string) => string, shownRoutine: (r: Routine) => boolean): BriefSection {
  const lines: BriefLine[] = [];
  const s = sayDo(i.logs, i.today);
  if (s.week.made) lines.push({ key: 'saydo', text: `Kept ${s.week.kept} of ${s.week.made} promises this week` });
  const y = addDays(i.today, -1);
  const yDone = new Set(i.routineLogs.filter((l) => l.date === y && l.done).map((l) => l.routineId));
  const week = weekKey(i.today);
  for (const r of i.routines) {
    if (!shownRoutine(r) || !isScheduled(r, weekdayOf(y)) || yDone.has(r.id)) continue;
    const shieldsLeft = r.shieldWeek === week ? r.shields : 1;
    if (shieldsLeft > 0) continue;
    // Yesterday may not be closed yet: count the run before it.
    const streak = streakFromLogs(r, i.routineLogs, y, { todayPending: true });
    if (streak <= 0) continue;
    lines.push({ key: `risk:${r.id}`, text: `${text(r.name)}: ${streak}-day streak at risk, no shield left`, tone: 'late' });
  }
  return section('week', 'This week', lines);
}

/** The briefing for `input.today`, in order, empty sections dropped. */
export function buildBrief(input: BriefInput): BriefSection[] {
  const money = input.money;
  const text = (s: string) => (money ? s : withoutAmounts(s)).replace(/\s+/g, ' ').trim();
  const shownRoutine = (r: Routine) => money || areaOf(r) !== 'money';
  const allowed = (d: DatedItem) => money || (d.kind !== 'bill' && d.area !== 'money');
  const open = input.dated.filter((d) => isOpen(d) && allowed(d)).sort(byWhen);
  return [
    todaySection(input, text, shownRoutine),
    dueSection(input, open, text),
    comingSection(input, open, text),
    yesterdaySection(input, text, shownRoutine),
    peopleSection(input),
    weekSection(input, text, shownRoutine),
  ].filter((s) => s.lines.length > 0);
}

/** One line as read: "Send the invoice (2 days late)". */
export function lineText(l: BriefLine): string {
  return l.pill ? `${l.text} (${l.pill})` : l.text;
}

/** The briefing as plain text, for `look` and for Claude: a heading line per section, then its lines. */
export function briefText(sections: readonly BriefSection[]): string {
  if (!sections.length) return 'Nothing to brief: no classes, routines, dated items or people due.';
  return sections
    .map((s) => [`${s.title}:`, ...s.lines.map((l) => `- ${lineText(l)}`), ...(s.more ? [`- and ${s.more} more`] : [])].join('\n'))
    .join('\n');
}

/** The briefing as sentences to read aloud, one at a time. */
export function briefSentences(sections: readonly BriefSection[]): string[] {
  const out: string[] = [];
  for (const s of sections) {
    out.push(`${s.title}.`);
    for (const l of s.lines) out.push(`${l.pill ? `${l.text}, ${l.pill}` : l.text}.`.replace(/\.\.$/, '.'));
    if (s.more) out.push(`And ${s.more} more.`);
  }
  return out;
}

/** The most urgent lines of sections 2 and 3, short, for the digest: at most five. */
export function briefDigestLines(sections: readonly BriefSection[], max = 5): string[] {
  return sections
    .filter((s) => s.id === 'due' || s.id === 'coming')
    .flatMap((s) => s.lines.map(lineText))
    .slice(0, max);
}
