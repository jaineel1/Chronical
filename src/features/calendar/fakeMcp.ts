/**
 * A fake of the host's `mcp` capability with one Google Calendar behind it, for unit tests. It answers
 * the five tools in the shapes observed on the real connector (local times, `events` absent when there
 * are none, `start.dateTime` with an offset), keeps every call, and can fail a call on purpose:
 * `failNext` rejects before the tool runs, `loseNext` runs it and then rejects (an answer lost).
 */
import type { HostMcp, HostMcpResult } from '@/lib/claude/host';
import { SERVER } from './mirror';

export interface FakeEvent {
  id: string;
  calendarId: string;
  summary: string;
  description?: string;
  start: { dateTime?: string; date?: string; timeZone?: string };
  end: { dateTime?: string; date?: string; timeZone?: string };
  created: string;
  reminders: { useDefault: boolean; overrides?: { method: string; minutes: number }[] };
  status: string;
}

export const MAIN = 'him@example.com';
const OFFSET = '+05:30';

export class FakeCalendar implements Pick<HostMcp, 'callTool' | 'listTools'> {
  calendars = [
    { id: MAIN, summary: MAIN, timeZone: 'Asia/Kolkata' },
    { id: 'family123@group.calendar.google.com', summary: 'Family', timeZone: 'Asia/Kolkata' },
  ];
  events = new Map<string, FakeEvent>();
  calls: { tool: string; input: Record<string, unknown> }[] = [];
  /** Whether he said yes to the connector for the page. */
  allowed = false;
  /** Codes to reject the next calls with, before the tool runs. */
  failNext: { code: string; retryable?: boolean }[] = [];
  /** The next write runs, then its answer is lost with this code. */
  loseNext: string | null = null;
  private seq = 0;
  private clock = 0;

  async listTools(): Promise<{ servers: { server: string; authStatus: string; tools: { name: string; description: string }[] }[] }> {
    return {
      servers: [
        {
          server: SERVER,
          authStatus: this.allowed ? 'connected' : 'unknown',
          tools: ['list_calendars', 'list_events', 'create_event', 'update_event', 'delete_event'].map((name) => ({ name, description: this.allowed ? name : '' })),
        },
      ],
    };
  }

  async describeTool(): Promise<never> {
    throw Object.assign(new Error('no schema'), { code: 'bad_request' });
  }

  writes(): { tool: string; input: Record<string, unknown> }[] {
    return this.calls.filter((c) => c.tool !== 'list_events' && c.tool !== 'list_calendars');
  }

  mine(): FakeEvent[] {
    return [...this.events.values()].filter((e) => /chronicle:/.test(e.description ?? ''));
  }

  async callTool(server: string, tool: string, input: unknown = {}): Promise<HostMcpResult> {
    const args = (input ?? {}) as Record<string, unknown>;
    this.calls.push({ tool, input: JSON.parse(JSON.stringify(args)) as Record<string, unknown> });
    if (server !== SERVER) throw Object.assign(new Error('not connected'), { code: 'server_not_connected' });
    const fail = this.failNext.shift();
    if (fail) throw Object.assign(new Error(fail.code), fail);
    this.allowed = true;
    const payload = this.run(tool, args);
    if (this.loseNext && tool !== 'list_events' && tool !== 'list_calendars') {
      const code = this.loseNext;
      this.loseNext = null;
      throw Object.assign(new Error(code), { code, retryable: code === 'server_unavailable' });
    }
    return { payload, content: [] };
  }

  private time(t: unknown, allDay: boolean): FakeEvent['start'] {
    const s = String(t);
    return allDay ? { date: s.slice(0, 10) } : { dateTime: `${s.slice(0, 19)}${OFFSET}`, timeZone: 'Asia/Kolkata' };
  }

  private run(tool: string, a: Record<string, unknown>): unknown {
    const cal = typeof a.calendarId === 'string' ? a.calendarId : MAIN;
    if (tool === 'list_calendars') return { calendars: this.calendars };
    if (tool === 'create_event') {
      if (a.timeZone !== undefined) throw Object.assign(new Error('timeZone must not be sent'), { code: 'tool_error' });
      const allDay = a.allDay === true;
      const e: FakeEvent = {
        id: `ev${++this.seq}`,
        calendarId: cal,
        summary: String(a.summary),
        description: typeof a.description === 'string' ? a.description : undefined,
        start: this.time(a.startTime, allDay),
        end: this.time(a.endTime, allDay),
        created: new Date(Date.UTC(2026, 10, 1) + ++this.clock * 1000).toISOString(),
        reminders: Array.isArray(a.overrideReminders) ? { useDefault: false, overrides: a.overrideReminders as { method: string; minutes: number }[] } : { useDefault: true },
        status: 'confirmed',
      };
      this.events.set(e.id, e);
      return { ...e, htmlLink: `https://calendar.example/${e.id}` };
    }
    if (tool === 'update_event' || tool === 'delete_event') {
      const e = this.events.get(String(a.eventId));
      if (!e || e.calendarId !== cal) throw Object.assign(new Error('Not Found'), { code: 'tool_error' });
      if (tool === 'delete_event') {
        this.events.delete(e.id);
        return { id: e.id, status: 'cancelled' };
      }
      const allDay = a.allDay === true || (a.allDay === undefined && !!e.start.date);
      if (typeof a.summary === 'string') e.summary = a.summary;
      if (typeof a.description === 'string') e.description = a.description;
      if (a.startTime) e.start = this.time(a.startTime, allDay);
      if (a.endTime) e.end = this.time(a.endTime, allDay);
      if (Array.isArray(a.overrideReminders)) e.reminders = { useDefault: false, overrides: a.overrideReminders as { method: string; minutes: number }[] };
      return { ...e };
    }
    if (tool === 'list_events') {
      const from = String(a.startTime ?? '');
      const to = String(a.endTime ?? '');
      const text = typeof a.fullText === 'string' ? a.fullText.toLowerCase() : '';
      const events = [...this.events.values()].filter((e) => {
        if (e.calendarId !== cal) return false;
        const s = (e.start.dateTime ?? `${e.start.date}T00:00:00`).slice(0, 19);
        const en = (e.end.dateTime ?? `${e.end.date}T00:00:00`).slice(0, 19);
        if (!(s < to && en > from)) return false;
        return !text || `${e.summary}\n${e.description ?? ''}`.toLowerCase().includes(text);
      });
      return { summary: cal, timeZone: 'Asia/Kolkata', defaultReminders: [{ method: 'popup', minutes: 30 }], ...(events.length ? { events: events.map((e) => ({ ...e })) } : {}) };
    }
    throw Object.assign(new Error(`unknown tool ${tool}`), { code: 'not_in_manifest' });
  }
}
