/**
 * What his calendar should hold, worked out from the game: pure, no calls. `wantedEvents` turns plan
 * blocks, dated items, routine windows and timetable classes into events; `planOps` compares them with
 * the links (what was sent before) and says what to create, update and delete.
 *
 * Times: day keys roll over at 4 AM, but the calendar is wall-clock. A time before the rollover hour
 * belongs to the small hours after the game day, so a 01:00 block of Sat is Sun 01:00 on the calendar,
 * and '24:00' is midnight at the start of the next date.
 */
import type { CalendarLink, DatedItem, PlanBlock, Routine, Settings, TimetableEntry } from '@/data/types';
import { addDays, weekdayOf } from '@/lib/dates';

/** Every event Chronicle writes ends its description with this, then its key. */
export const MARKER = 'chronicle:';
/** Dated items are mirrored from today to this many days ahead. */
export const DATED_DAYS = 14;
/** A timed dated item is an event of this many minutes, whatever work it still asks for. */
export const DATED_MINUTES = 30;
export const SUMMARY_CHARS = 120;
export const ALERT_CHOICES = [0, 5, 10, 15, 30] as const;
export const DEFAULT_ALERT_MIN = 10;
/** The connector's display name, as the artifact declares it. */
export const SERVER = 'Google Calendar';

export type CalendarSettings = NonNullable<Settings['calendar']>;
export interface MirrorWhat {
  plan: boolean;
  dated: boolean;
  routines: boolean;
  classes: boolean;
}

/** Which things are mirrored: plan, dated and routines on unless switched off; classes off unless on. */
export function whatOf(cal: Settings['calendar']): MirrorWhat {
  const w = cal?.what ?? {};
  return { plan: w.plan !== false, dated: w.dated !== false, routines: w.routines !== false, classes: w.classes === true };
}

export function alertOf(cal: Settings['calendar']): number {
  const n = cal?.alertMin;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 24 * 60 ? Math.round(n) : DEFAULT_ALERT_MIN;
}

/** One event as his calendar should have it. */
export interface WantedEvent {
  key: string;
  /** Game day it belongs to (the link's `date`). */
  date: string;
  summary: string;
  description: string;
  /** Local wall-clock ISO with no offset: '2026-11-29T07:00:00'. */
  start: string;
  end: string;
  allDay: boolean;
  /** Popup minutes before; timed events only. */
  alertMin?: number;
  /** Fingerprint of all of the above. */
  sent: string;
  /** Done or dropped after its time: left on the calendar as it is, never written again. */
  frozen?: boolean;
}

export interface MirrorInput {
  today: string;
  now: Date;
  rolloverHour: number;
  what: MirrorWhat;
  alertMin: number;
  /** Today's and tomorrow's plans. */
  plans: { date: string; plan?: readonly PlanBlock[] }[];
  dated: readonly DatedItem[];
  routines: readonly Routine[];
  /** `${routineId}:${date}` of every routine done on today or tomorrow. */
  routinesDone: ReadonlySet<string>;
  timetable: readonly TimetableEntry[];
}

const DAY = 24 * 60;

/** 'HH:MM' (00:00 to 24:00) to minutes, or undefined. */
export function minuteOf(text: string | undefined): number | undefined {
  const m = /^(\d{1,2}):(\d{2})$/.exec((text ?? '').trim());
  if (!m) return undefined;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (min > 59 || h > 24 || (h === 24 && min > 0)) return undefined;
  return h * 60 + min;
}

/** Minutes into the game day: a time before the rollover hour is in the small hours after it. */
export function gameMinute(text: string | undefined, rolloverHour: number): number | undefined {
  const m = minuteOf(text);
  if (m === undefined) return undefined;
  return m < rolloverHour * 60 ? m + DAY : m;
}

/** A game-day span from two clock times; an end at or before the start runs past midnight if that is under 12 hours. */
export function spanOf(start: string | undefined, end: string | undefined, rolloverHour: number): { s: number; e: number } | undefined {
  const s = gameMinute(start, rolloverHour);
  let e = gameMinute(end, rolloverHour);
  if (s === undefined || e === undefined) return undefined;
  if (e <= s) {
    if (e + DAY - s > 12 * 60 || e + DAY === s) return undefined;
    e += DAY;
  }
  return { s, e };
}

/** The wall-clock moment `minute` minutes after the start of `day` (minutes may run past 24 hours). */
export function wallClock(day: string, minute: number): string {
  const date = addDays(day, Math.floor(minute / DAY));
  const m = ((minute % DAY) + DAY) % DAY;
  return `${date}T${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;
}

/** A Date as local wall-clock ISO with no offset. */
export function localIso(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function summaryOf(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim() || 'Chronicle';
  return t.length > SUMMARY_CHARS ? `${t.slice(0, SUMMARY_CHARS - 1).trimEnd()}…` : t;
}

export function descriptionOf(key: string, extra?: string): string {
  const lines = [extra?.trim(), 'From Chronicle. Change it there: edits made here are replaced.', `${MARKER}${key}`].filter(Boolean);
  return lines.join('\n');
}

/** The key in an event's description: its last line, when that is our marker. */
export function markerOf(description: unknown): string | undefined {
  if (typeof description !== 'string') return undefined;
  // Calendars may hand descriptions back as HTML: line breaks become <br>, tags are dropped.
  const text = description.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim();
  const last = text.split(/\r?\n/).at(-1)?.trim() ?? '';
  if (!last.startsWith(MARKER)) return undefined;
  const key = last.slice(MARKER.length).trim();
  return key ? key : undefined;
}

/** A short stable hash (djb2), for fingerprints. */
function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export function fingerprint(e: Pick<WantedEvent, 'summary' | 'description' | 'start' | 'end' | 'allDay' | 'alertMin'>): string {
  return `${e.allDay ? 'd' : 't'}${hash(JSON.stringify([e.summary, e.description, e.start, e.end, e.allDay, e.allDay ? null : (e.alertMin ?? null)]))}`;
}

/** Whether a fingerprint was of an all-day event. */
export function sentAllDay(sent: string): boolean | undefined {
  return sent.startsWith('d') ? true : sent.startsWith('t') ? false : undefined;
}

function make(
  key: string,
  date: string,
  title: string,
  start: string,
  end: string,
  allDay: boolean,
  alertMin: number,
  frozen: boolean,
  extra?: string,
): WantedEvent {
  const base = { key, date, summary: summaryOf(title), description: descriptionOf(key, extra), start, end, allDay, alertMin: allDay ? undefined : alertMin };
  return { ...base, sent: fingerprint(base), ...(frozen ? { frozen: true } : {}) };
}

function inForce(e: TimetableEntry, date: string): boolean {
  if (e.day !== weekdayOf(date)) return false;
  if (e.from && date < e.from) return false;
  if (e.to && date > e.to) return false;
  return true;
}

function windowOf(window: string | undefined): [string, string] | undefined {
  const parts = (window ?? '').split(/\s*[-–—]\s*/);
  return parts.length === 2 ? [parts[0] ?? '', parts[1] ?? ''] : undefined;
}

/**
 * Everything the calendar should hold. A done or dropped thing is left out (so its event goes) while its
 * time is still to come, and kept frozen once its time has passed.
 */
export function wantedEvents(input: MirrorInput): WantedEvent[] {
  const { today, rolloverHour: ro, what, alertMin } = input;
  const now = localIso(input.now);
  const days = [today, addDays(today, 1)];
  const out: WantedEvent[] = [];
  const push = (key: string, date: string, title: string, span: { s: number; e: number }, closed: boolean, extra?: string) => {
    const start = wallClock(date, span.s);
    if (closed && start > now) return;
    out.push(make(key, date, title, start, wallClock(date, span.e), false, alertMin, closed, extra));
  };

  if (what.plan) {
    for (const { date, plan } of input.plans) {
      if (!days.includes(date)) continue;
      for (const b of plan ?? []) {
        const span = spanOf(b.start, b.end, ro);
        if (!span || !b.id || !b.text?.trim()) continue;
        push(`plan:${date}:${b.id}`, date, b.text, span, b.done === true);
      }
    }
  }

  if (what.dated) {
    const last = addDays(today, DATED_DAYS);
    for (const d of input.dated) {
      if (d.date < today || d.date > last || !d.text?.trim()) continue;
      const closed = !!(d.doneAt || d.droppedAt);
      const s = d.time ? gameMinute(d.time, ro) : undefined;
      if (s !== undefined) {
        // Hours of work left say how much is still to do, not how long the thing lasts: a timed item is a short marker with its alert.
        push(`dated:${d.id}`, d.date, d.text, { s, e: s + DATED_MINUTES }, closed);
        continue;
      }
      // All day: the whole calendar date. Done or dropped, it goes unless that date is over.
      const over = d.date < now.slice(0, 10);
      if (closed && !over) continue;
      out.push(make(`dated:${d.id}`, d.date, d.text, `${d.date}T00:00:00`, `${addDays(d.date, 1)}T00:00:00`, true, alertMin, closed));
    }
  }

  if (what.routines) {
    for (const date of days) {
      const wd = weekdayOf(date);
      for (const r of input.routines) {
        if (r.archived || (r.days.length > 0 && !r.days.includes(wd))) continue;
        const w = windowOf(r.window);
        const span = w ? spanOf(w[0], w[1], ro) : undefined;
        if (!span || !r.name?.trim()) continue;
        push(`routine:${r.id}:${date}`, date, r.name, span, input.routinesDone.has(`${r.id}:${date}`));
      }
    }
  }

  if (what.classes) {
    for (const date of days) {
      for (const e of input.timetable) {
        if (e.kind === 'break' || !inForce(e, date)) continue;
        const span = spanOf(e.start, e.end, ro);
        if (!span || !e.title?.trim()) continue;
        const extra = [e.room, e.teacher].filter((x) => x && x.trim()).join(', ');
        push(`class:${e.id}:${date}`, date, e.title, span, false, extra || undefined);
      }
    }
  }

  // One event per key: the first wins (a plan with two blocks of one id is a slip of the planner).
  const seen = new Set<string>();
  return out.filter((e) => (seen.has(e.key) ? false : (seen.add(e.key), true)));
}

/* ---------------------------------- planning --------------------------------- */

export type Op =
  | { kind: 'create'; want: WantedEvent }
  | { kind: 'update'; want: WantedEvent; link: CalendarLink }
  /** Delete the linked event; with `want`, create it again afterwards (all-day flipped, or another calendar). */
  | { kind: 'delete'; link: CalendarLink; then?: WantedEvent };

export interface Plan {
  ops: Op[];
  /** Links whose last write may or may not have happened: checked against the calendar first. */
  unsure: CalendarLink[];
  /** Links to forget without a call: the thing is gone and its time has passed (the event stays). */
  forget: CalendarLink[];
}

/** Where the event of a link starts, as best known. */
export function linkStart(link: Pick<CalendarLink, 'date'> & { start?: string }): string {
  return link.start ?? `${link.date}T00:00:00`;
}

/** The calendar date an event or a link sits on. */
export function dayOfStart(start: string): string {
  return start.slice(0, 10);
}

/**
 * Compare what should be with what was sent. `links` hold one row per key (the oldest). `calendarId`
 * is where events go now (undefined: his main calendar).
 */
export function planOps(wanted: readonly WantedEvent[], links: readonly CalendarLink[], calendarId: string | undefined, now: Date): Plan {
  const nowIso = localIso(now);
  const byKey = new Map(links.map((l) => [l.key, l]));
  const wantedKeys = new Set(wanted.map((w) => w.key));
  const plan: Plan = { ops: [], unsure: [], forget: [] };
  const here = (l: CalendarLink) => (l.calendarId ?? '') === (calendarId ?? '');

  for (const l of links) if (l.unsure) plan.unsure.push(l);

  for (const w of wanted) {
    const l = byKey.get(w.key);
    if (l?.unsure) continue;
    if (w.frozen) continue;
    if (!l || !l.eventId) {
      plan.ops.push({ kind: 'create', want: w });
      continue;
    }
    if (!here(l) || sentAllDay(l.sent) !== w.allDay) {
      plan.ops.push({ kind: 'delete', link: l, then: w });
      continue;
    }
    if (l.sent !== w.sent) plan.ops.push({ kind: 'update', want: w, link: l });
  }

  for (const l of links) {
    if (l.unsure || wantedKeys.has(l.key)) continue;
    if (l.eventId && linkStart(l) > nowIso) plan.ops.push({ kind: 'delete', link: l });
    else plan.forget.push(l);
  }
  return plan;
}

/* ---------------------------------- events ----------------------------------- */

/** An event as the connector returns it (only what is read). */
export interface CalEvent {
  id: string;
  summary?: string;
  description?: string;
  status?: string;
  created?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  reminders?: { useDefault?: boolean; overrides?: { method?: string; minutes?: number }[] };
}

/** An event time as local wall-clock ISO with no offset. */
export function eventTime(t: CalEvent['start']): string | undefined {
  if (t?.dateTime) return t.dateTime.slice(0, 19);
  if (t?.date) return `${t.date.slice(0, 10)}T00:00:00`;
  return undefined;
}

/** Whether an event on the calendar already says what `want` says, reminders included when it shows them. */
export function eventMatches(e: CalEvent, want: WantedEvent): boolean {
  if ((e.summary ?? '') !== want.summary) return false;
  if (markerOf(e.description) !== want.key || (e.description ?? '').trim() !== want.description) return false;
  if (eventTime(e.start) !== want.start || eventTime(e.end) !== want.end) return false;
  if (!!e.start?.date !== want.allDay) return false;
  if (want.allDay) return true;
  const o = e.reminders?.overrides;
  if (!o) return false;
  return o.length === 1 && o[0]?.method === 'popup' && o[0]?.minutes === want.alertMin;
}

/** Of several events carrying one key, the one to keep: the linked one, else the oldest. */
export function keeperOf(events: readonly CalEvent[], linkedId?: string): CalEvent | undefined {
  const linked = linkedId ? events.find((e) => e.id === linkedId) : undefined;
  if (linked) return linked;
  return [...events].sort((a, b) => (a.created ?? '').localeCompare(b.created ?? '') || a.id.localeCompare(b.id))[0];
}

/* ---------------------------------- errors ----------------------------------- */

/** Codes that mean the call never reached the calendar: nothing happened, so nothing is unsure. */
const NEVER_RAN = new Set([
  'needs_reauth',
  'server_not_connected',
  'selection_required',
  'server_not_found',
  'not_in_manifest',
  'blocked_by_policy',
  'approval_required',
  'bad_request',
  'not_granted',
  'capability_disabled',
  'capability_removed',
  'transform_error',
  'consent_required',
  'rate_limited',
  'user_changed',
  'self_only',
]);

export function codeOf(e: unknown): string {
  const c = (e as { code?: unknown } | null)?.code;
  return typeof c === 'string' && c ? c : 'upstream_error';
}

export function neverRan(code: string): boolean {
  return NEVER_RAN.has(code);
}

/** Codes after which the pass stops: the next call would fail the same way. */
export function stopsPass(code: string): boolean {
  return NEVER_RAN.has(code) || code === 'server_unavailable' || code === 'upstream_error';
}

/** One plain line for an error code, with the way back. */
export function problemLine(code: string): string {
  switch (code) {
    case 'server_not_connected':
    case 'server_not_found':
      return 'Add Google Calendar in Claude: Settings, Connectors.';
    case 'needs_reauth':
      return 'Google Calendar needs you to sign in again: Claude, Settings, Connectors, reconnect it.';
    case 'selection_required':
      return 'You have two Google Calendar connectors. Pick one when Claude asks, then press Send now.';
    case 'not_in_manifest':
      return 'Chronicle is not allowed to use Google Calendar here. Allow it for this page in Claude, then press Send now.';
    case 'approval_required':
    case 'consent_required':
      return 'Claude needs your yes before Chronicle can write to your calendar. Press Send now and allow it.';
    case 'blocked_by_policy':
      return 'Your organisation does not allow Google Calendar here. Ask whoever runs your Claude account.';
    case 'not_granted':
    case 'capability_disabled':
    case 'capability_removed':
      return 'This view cannot reach your connectors. Open Chronicle in Claude on the web or in the app.';
    case 'server_unavailable':
      return 'Google Calendar did not answer. Nothing is sent twice: the next pass checks first.';
    case 'tool_error':
      return 'Google Calendar refused one change. The next pass checks it.';
    case 'rate_limited':
      return 'Too many calls just now. Wait a minute, then press Send now.';
    default:
      return 'Google Calendar had a problem. The next pass checks what arrived before it writes again.';
  }
}
