/**
 * One pass of sending the schedule to his calendar: the calls. What to send is worked out in mirror.ts;
 * this file makes the calls in an order that never makes a second event for one thing:
 *
 * 1. Read the links (one per key; a twin row from a second device is folded in and its key checked).
 * 2. Every day that will get a new event, and every day an unsure link touches, is listed once with
 *    `fullText: "chronicle:"`. Events whose marker names a key are adopted; two with one key: the newer
 *    goes. An unsure link is settled by what the list shows.
 * 3. Then deletes, updates and creates. A link is marked unsure before each write and cleared on its
 *    answer; a write whose answer is lost (server_unavailable, upstream_error, ...) stays unsure and is
 *    checked against the calendar on the next pass, never repeated blindly.
 *
 * Only events whose description ends with our marker are ever touched.
 */
import { calendarLinkRepo } from '@/data/calendarLinkRepo';
import { profileRepo } from '@/data/repo';
import type { CalendarLink } from '@/data/types';
import type { HostMcp } from '@/lib/claude/host';
import { addDays, todayKey } from '@/lib/dates';
import {
  MARKER,
  SERVER,
  codeOf,
  dayOfStart,
  eventMatches,
  eventTime,
  keeperOf,
  linkStart,
  localIso,
  markerOf,
  neverRan,
  planOps,
  stopsPass,
  wantedEvents,
  type CalEvent,
  type WantedEvent,
} from './mirror';
import { readMirrorInput } from './queries';
import type { PassCounts } from './status';

export type CalendarMcp = Pick<HostMcp, 'callTool'>;

export interface PassReport extends PassCounts {
  /** Calls made. */
  calls: number;
  /** The code of the failure that stopped or marred the pass. */
  error?: string;
  /** The pass did nothing because sending is off. */
  off?: boolean;
}

export interface CalendarInfo {
  id: string;
  summary: string;
  main: boolean;
}

/** Thrown with the connector's code, so callers branch on `code`. */
export class CalendarCallError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A read, retried once when the host stamps it retryable. Writes never go through here. */
async function read(mcp: CalendarMcp, tool: string, input: Record<string, unknown>, count: () => void): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    count();
    try {
      return (await mcp.callTool(SERVER, tool, input))?.payload;
    } catch (e) {
      const retryable = (e as { retryable?: unknown } | null)?.retryable === true;
      if (!retryable || attempt > 0) throw new CalendarCallError(codeOf(e));
      const after = (e as { retryAfterMs?: unknown }).retryAfterMs;
      await sleep(Math.min(5000, typeof after === 'number' && after > 0 ? after : 400 + Math.random() * 800));
    }
  }
}

function calArg(calendarId: string | undefined): { calendarId?: string } {
  return calendarId ? { calendarId } : {};
}

/** His calendars, the main one marked (its id is an address equal to its name). */
export async function listCalendars(mcp: CalendarMcp): Promise<CalendarInfo[]> {
  const payload = (await read(mcp, 'list_calendars', {}, () => undefined)) as { calendars?: unknown } | undefined;
  const rows = Array.isArray(payload?.calendars) ? (payload.calendars as { id?: unknown; summary?: unknown }[]) : [];
  return rows
    .filter((c) => typeof c.id === 'string' && c.id)
    .map((c) => {
      const id = String(c.id);
      const summary = typeof c.summary === 'string' && c.summary.trim() ? c.summary.trim() : id;
      return { id, summary, main: id.includes('@') && id === summary };
    });
}

/** The calendar to use: one named "Chronicle" if he has one, else his main one. */
export function chooseCalendar(calendars: readonly CalendarInfo[]): CalendarInfo | undefined {
  return calendars.find((c) => c.summary.toLowerCase() === 'chronicle') ?? calendars.find((c) => c.main) ?? calendars[0];
}

/** Events carrying our marker on one calendar date. */
async function listDay(mcp: CalendarMcp, calendarId: string | undefined, date: string, count: () => void): Promise<CalEvent[]> {
  return listRange(mcp, calendarId, `${date}T00:00:00`, `${addDays(date, 1)}T00:00:00`, count);
}

async function listRange(mcp: CalendarMcp, calendarId: string | undefined, startTime: string, endTime: string, count: () => void): Promise<CalEvent[]> {
  const out: CalEvent[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 5; page++) {
    const payload = (await read(mcp, 'list_events', { ...calArg(calendarId), startTime, endTime, fullText: MARKER, pageSize: 250, ...(pageToken ? { pageToken } : {}) }, count)) as
      | { events?: unknown; nextPageToken?: unknown }
      | undefined;
    const events = Array.isArray(payload?.events) ? (payload.events as CalEvent[]) : [];
    for (const e of events) if (e && typeof e.id === 'string' && e.status !== 'cancelled' && markerOf(e.description)) out.push(e);
    pageToken = typeof payload?.nextPageToken === 'string' && payload.nextPageToken ? payload.nextPageToken : undefined;
    if (!pageToken) break;
  }
  return out;
}

function createInput(w: WantedEvent, calendarId: string | undefined): Record<string, unknown> {
  return {
    ...calArg(calendarId),
    summary: w.summary,
    startTime: w.start,
    endTime: w.end,
    description: w.description,
    notificationLevel: 'NONE',
    ...(w.allDay ? { allDay: true } : { overrideReminders: [{ method: 'popup', minutes: w.alertMin ?? 0 }] }),
  };
}

function updateInput(w: WantedEvent, eventId: string, calendarId: string | undefined): Record<string, unknown> {
  return {
    eventId,
    ...calArg(calendarId),
    summary: w.summary,
    startTime: w.start,
    endTime: w.end,
    description: w.description,
    notificationLevel: 'NONE',
    ...(w.allDay ? { allDay: true } : { overrideReminders: [{ method: 'popup', minutes: w.alertMin ?? 0 }] }),
  };
}

/** One link per key (the oldest); twins are removed, and a key whose twins disagree is marked unsure. */
async function primaryLinks(from: string): Promise<CalendarLink[]> {
  const rows = await calendarLinkRepo.onOrAfter(from);
  const groups = new Map<string, CalendarLink[]>();
  for (const r of rows) groups.set(r.key, [...(groups.get(r.key) ?? []), r]);
  const out: CalendarLink[] = [];
  for (const group of groups.values()) {
    group.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    let first = group[0]!;
    const others = group.slice(1);
    if (others.length) {
      const disagree = others.some((o) => o.eventId !== first.eventId || o.unsure);
      for (const o of others) await calendarLinkRepo.remove(o.id);
      if (disagree) first = await calendarLinkRepo.put({ key: first.key, date: first.date, sent: first.sent, unsure: true });
    }
    out.push(first);
  }
  return out;
}

const ZERO: PassCounts = { created: 0, updated: 0, deleted: 0, adopted: 0 };

/** One pass. Resolves with what it did; a failure is in `error`, never thrown. */
export async function runPass(mcp: CalendarMcp, now: Date = new Date()): Promise<PassReport> {
  const report: PassReport = { ...ZERO, calls: 0 };
  const count = () => void report.calls++;
  const profile = await profileRepo.get();
  const cal = profile?.settings.calendar;
  if (!profile || !cal?.on) return { ...report, off: true };

  const input = await readMirrorInput(profile, now);
  const today = input.today;
  const nowIso = localIso(now);
  const target = cal.calendarId || undefined;
  const tKey = target ?? '';
  const wanted = wantedEvents(input);
  const wantedBy = new Map(wanted.map((w) => [w.key, w]));

  /** Make one write; false when the pass must stop. */
  const write = async (tool: string, args: Record<string, unknown>, onOk: (payload: unknown) => Promise<void>, onNeverRan: () => Promise<void>): Promise<boolean> => {
    count();
    try {
      const payload = (await mcp.callTool(SERVER, tool, args))?.payload;
      await onOk(payload);
      return true;
    } catch (e) {
      const code = codeOf(e);
      report.error = code;
      // The call never reached the calendar: undo the unsure mark. Otherwise it may have happened: keep it.
      if (neverRan(code)) await onNeverRan();
      return !stopsPass(code);
    }
  };

  try {
    let links = await primaryLinks(today);
    let linkBy = new Map(links.map((l) => [l.key, l]));
    const first = planOps(wanted, links, target, now);

    // Days to read before writing: where new events go, and where unsure links may have left one.
    const days = new Map<string, Set<string>>();
    const need = (calendarId: string | undefined, date: string) => {
      const k = calendarId ?? '';
      days.set(k, (days.get(k) ?? new Set()).add(date));
    };
    for (const op of first.ops) {
      if (op.kind === 'create') need(target, dayOfStart(op.want.start));
      if (op.kind === 'delete' && op.then) need(target, dayOfStart(op.then.start));
    }
    for (const l of first.unsure) {
      need(l.calendarId || target, dayOfStart(linkStart(l)));
      const w = wantedBy.get(l.key);
      if (w) need(target, dayOfStart(w.start));
    }

    const listed = new Set<string>();
    const found = new Map<string, Map<string, CalEvent[]>>();
    for (const [calKey, dates] of days) {
      const byKey = found.get(calKey) ?? new Map<string, CalEvent[]>();
      found.set(calKey, byKey);
      const seen = new Set<string>();
      for (const date of [...dates].sort()) {
        for (const e of await listDay(mcp, calKey || undefined, date, count)) {
          if (seen.has(e.id)) continue;
          seen.add(e.id);
          const key = markerOf(e.description)!;
          byKey.set(key, [...(byKey.get(key) ?? []), e]);
        }
        listed.add(`${calKey}|${date}`);
      }
    }

    // Settle what the lists show.
    for (const [calKey, byKey] of found) {
      for (const [key, events] of byKey) {
        const link = linkBy.get(key);
        const want = wantedBy.get(key);
        const linkedHere = link && (link.calendarId ?? '') === calKey ? link.eventId : undefined;
        const keep = keeperOf(events, linkedHere)!;
        for (const extra of events) {
          if (extra.id === keep.id) continue;
          const ok = await write('delete_event', { eventId: extra.id, ...calArg(calKey || undefined), notificationLevel: 'NONE' }, async () => void report.deleted++, async () => undefined);
          if (!ok) return report;
        }
        const keepStart = eventTime(keep.start) ?? `${want?.date ?? today}T00:00:00`;
        if (want && calKey === tKey) {
          if (!link || link.eventId !== keep.id || link.unsure || (link.calendarId ?? '') !== tKey) {
            const matches = !want.frozen && eventMatches(keep, want);
            await calendarLinkRepo.put({
              key,
              date: want.date,
              eventId: keep.id,
              calendarId: target,
              start: keepStart,
              // An adopted event that differs is updated (or replaced, when all-day flipped) below.
              sent: matches || want.frozen ? want.sent : `${keep.start?.date ? 'd' : 't'}?`,
            });
            if (!link?.eventId || link.eventId !== keep.id) report.adopted++;
          }
        } else if (link && linkedHere === keep.id) {
          if (link.unsure) await calendarLinkRepo.put({ key, date: link.date, sent: link.sent, start: keepStart });
        } else if (keepStart > nowIso) {
          // Ours, for nothing the game still holds (another device's leftover): it goes.
          const ok = await write('delete_event', { eventId: keep.id, ...calArg(calKey || undefined), notificationLevel: 'NONE' }, async () => void report.deleted++, async () => undefined);
          if (!ok) return report;
        }
      }
    }

    // Unsure links whose event the lists did not show: it is gone, or was never made.
    for (const l of first.unsure) {
      const calKey = l.calendarId || tKey;
      const lists = days.get(calKey);
      if (!lists || !lists.has(dayOfStart(linkStart(l)))) continue;
      if (found.get(calKey)?.has(l.key)) continue;
      const w = wantedBy.get(l.key);
      if (w && !w.frozen) await calendarLinkRepo.put({ key: l.key, date: w.date, sent: '', eventId: undefined, calendarId: target, start: w.start });
      else await calendarLinkRepo.remove(l.id);
    }

    links = await primaryLinks(today);
    linkBy = new Map(links.map((l) => [l.key, l]));
    const plan = planOps(wanted, links, target, now);
    for (const l of plan.forget) await calendarLinkRepo.remove(l.id);

    const create = async (w: WantedEvent): Promise<boolean> => {
      // Never create on a day that was not read first in this pass.
      if (!listed.has(`${tKey}|${dayOfStart(w.start)}`)) return true;
      const prev = linkBy.get(w.key);
      await calendarLinkRepo.put({ key: w.key, date: w.date, sent: prev?.sent ?? '', eventId: undefined, calendarId: target, start: w.start, unsure: true });
      return write(
        'create_event',
        createInput(w, target),
        async (payload) => {
          const id = (payload as { id?: unknown } | undefined)?.id;
          if (typeof id !== 'string' || !id) return; // no id came back: stays unsure, the next pass looks
          await calendarLinkRepo.put({ key: w.key, date: w.date, sent: w.sent, eventId: id, calendarId: target, start: w.start });
          report.created++;
        },
        async () => {
          if (prev) await calendarLinkRepo.put({ key: w.key, date: prev.date, sent: prev.sent, eventId: prev.eventId, calendarId: prev.calendarId, start: prev.start });
          else {
            const row = await calendarLinkRepo.byKey(w.key);
            if (row) await calendarLinkRepo.remove(row.id);
          }
        },
      );
    };

    const restore = (l: CalendarLink) => async () => void (await calendarLinkRepo.put({ key: l.key, date: l.date, sent: l.sent, eventId: l.eventId, calendarId: l.calendarId, start: l.start }));

    for (const op of plan.ops) {
      if (op.kind !== 'delete') continue;
      const l = op.link;
      await calendarLinkRepo.put({ key: l.key, date: l.date, sent: l.sent, unsure: true });
      let gone = false;
      const ok = await write(
        'delete_event',
        { eventId: l.eventId, ...calArg(l.calendarId || undefined), notificationLevel: 'NONE' },
        async () => {
          report.deleted++;
          gone = true;
          if (op.then) await calendarLinkRepo.put({ key: l.key, date: op.then.date, sent: '', eventId: undefined, calendarId: target, start: op.then.start });
          else await calendarLinkRepo.remove(l.id);
        },
        restore(l),
      );
      if (!ok) return report;
      if (op.then && gone) {
        linkBy.delete(l.key);
        if (!(await create(op.then))) return report;
      }
    }
    for (const op of plan.ops) {
      if (op.kind !== 'update') continue;
      const l = op.link;
      const w = op.want;
      await calendarLinkRepo.put({ key: l.key, date: l.date, sent: l.sent, unsure: true });
      const ok = await write(
        'update_event',
        updateInput(w, l.eventId!, target),
        async () => {
          await calendarLinkRepo.put({ key: w.key, date: w.date, sent: w.sent, eventId: l.eventId, calendarId: target, start: w.start });
          report.updated++;
        },
        restore(l),
      );
      if (!ok) return report;
    }
    for (const op of plan.ops) {
      if (op.kind !== 'create') continue;
      if (!(await create(op.want))) return report;
    }

    await calendarLinkRepo.clearBefore(addDays(today, -1));
    return report;
  } catch (e) {
    report.error = e instanceof CalendarCallError ? e.code : codeOf(e);
    return report;
  }
}

/**
 * Turning off with "Also remove what Chronicle put there": every event of ours still to come on the
 * calendar in use (the next 16 days) is deleted, and the links go. Past events stay. Throws
 * CalendarCallError on a failure; what was deleted before it stays deleted.
 */
export async function removeFuture(mcp: CalendarMcp, calendarId: string | undefined, rolloverHour: number, now: Date = new Date()): Promise<number> {
  const nowIso = localIso(now);
  const today = todayKey(rolloverHour, now);
  const events = await listRange(mcp, calendarId, nowIso, `${addDays(today, 17)}T00:00:00`, () => undefined);
  let n = 0;
  for (const e of events) {
    const start = eventTime(e.start);
    if (!start || start <= nowIso) continue;
    try {
      await mcp.callTool(SERVER, 'delete_event', { eventId: e.id, ...calArg(calendarId), notificationLevel: 'NONE' });
      n++;
    } catch (err) {
      throw new CalendarCallError(codeOf(err));
    }
  }
  for (const l of await calendarLinkRepo.onOrAfter(addDays(today, -1))) {
    if (linkStart(l) > nowIso || l.date >= today) await calendarLinkRepo.remove(l.id);
  }
  return n;
}
