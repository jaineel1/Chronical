/**
 * Projects (ongoing work with an outcome: a client site, a module, a side build) and the time he put
 * into them. A session is one row: a project, a game day, minutes (1 to `SESSION_MAX_MINUTES`) and what
 * got done. Status absent means active. A link is stored and shown, never fetched.
 */
import { db } from './db';
import { patch, stamp } from './repo';
import type { Project, WorkSession } from './types';
import { addDays, weekdayOf } from '@/lib/dates';

export const SESSION_MAX_MINUTES = 960;
export const PROJECT_NAME_CHARS = 80;
export const PROJECT_CLIENT_CHARS = 40;
export const PROJECT_OUTCOME_CHARS = 200;
export const PROJECT_LINK_CHARS = 300;
export const SESSION_TEXT_CHARS = 160;
/** Weeks the bars on the list show. */
export const BAR_WEEKS = 4;

export type ProjectStatus = 'active' | 'paused' | 'done';

export interface ProjectDraft {
  name: string;
  client?: string;
  dueDate?: string;
  outcome?: string;
  link?: string;
  status?: ProjectStatus;
  note?: string;
}

/** A project with its hours, as of `today`. */
export interface ProjectWithTotals {
  project: Project;
  /** Minutes this week (Monday to today). */
  weekMinutes: number;
  totalMinutes: number;
  /** Minutes per week, oldest first, the last entry this week. `BAR_WEEKS` long. */
  weeks: number[];
  lastOn?: string;
}

/** Whole minutes from 1 to 960, or undefined. */
export function cleanMinutes(v: unknown): number | undefined {
  if (typeof v === 'boolean' || v === null || v === undefined || v === '') return undefined;
  const n = Math.round(typeof v === 'string' ? Number(v.trim()) : Number(v));
  return Number.isFinite(n) && n >= 1 && n <= SESSION_MAX_MINUTES ? n : undefined;
}

/** An http or https address, or undefined. Nothing else is stored as a link. */
export function cleanLink(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  let s = v.trim();
  if (!s || s.length > PROJECT_LINK_CHARS || /\s/.test(s)) return undefined;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.includes('.') ? u.href : undefined;
  } catch {
    return undefined;
  }
}

function line(v: string | undefined, max: number): string | undefined {
  const s = (v ?? '').trim().replace(/\s+/g, ' ').slice(0, max).trim();
  return s || undefined;
}

export function statusOf(p: Project): ProjectStatus {
  return p.status ?? 'active';
}

/** The Monday of the week a day key is in. */
export function weekStart(key: string): string {
  return addDays(key, -((weekdayOf(key) + 6) % 7));
}

/** Totals of a project's sessions as of `today` (pure). */
export function totalsFor(project: Project, sessions: readonly WorkSession[], today: string): ProjectWithTotals {
  const thisWeek = weekStart(today);
  const starts = Array.from({ length: BAR_WEEKS }, (_, i) => addDays(thisWeek, -7 * (BAR_WEEKS - 1 - i)));
  const weeks = starts.map(() => 0);
  let total = 0;
  let lastOn: string | undefined;
  for (const s of sessions) {
    total += s.minutes;
    if (!lastOn || s.date > lastOn) lastOn = s.date;
    if (s.date > today) continue;
    for (let i = BAR_WEEKS - 1; i >= 0; i--) {
      if (s.date >= starts[i]!) {
        weeks[i]! += s.minutes;
        break;
      }
    }
  }
  return { project, weekMinutes: weeks[BAR_WEEKS - 1] ?? 0, totalMinutes: total, weeks, ...(lastOn ? { lastOn } : {}) };
}

/** Active first, nearest due date first, no due date after, then by name; paused, then done. */
export function byNeed(a: ProjectWithTotals, b: ProjectWithTotals): number {
  const rank = { active: 0, paused: 1, done: 2 } as const;
  const ra = rank[statusOf(a.project)];
  const rb = rank[statusOf(b.project)];
  if (ra !== rb) return ra - rb;
  const da = a.project.dueDate ?? '9999-99-99';
  const dbb = b.project.dueDate ?? '9999-99-99';
  return da.localeCompare(dbb) || a.project.name.localeCompare(b.project.name);
}

function bySession(a: WorkSession, b: WorkSession): number {
  return a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}

export const projectRepo = {
  async add(draft: ProjectDraft): Promise<Project> {
    const name = line(draft.name, PROJECT_NAME_CHARS);
    if (!name) throw new Error('A project needs a name.');
    const client = line(draft.client, PROJECT_CLIENT_CHARS);
    const outcome = line(draft.outcome, PROJECT_OUTCOME_CHARS);
    const link = cleanLink(draft.link);
    const note = line(draft.note, 400);
    const row = stamp<Project>({
      name,
      ...(client ? { client } : {}),
      ...(draft.dueDate ? { dueDate: draft.dueDate } : {}),
      ...(outcome ? { outcome } : {}),
      ...(link ? { link } : {}),
      ...(note ? { note } : {}),
      ...(draft.status && draft.status !== 'active' ? { status: draft.status } : {}),
    });
    await db.projects.put(row);
    return row;
  },

  async get(id: string): Promise<Project | undefined> {
    return db.projects.get(id);
  },

  /** Every project, put away ones included. */
  async all(): Promise<Project[]> {
    return db.projects.toArray();
  },

  /**
   * Change a project. Text fields: an empty string clears. `dueDate` null clears. A link that is not
   * http or https throws, so a bad address is never kept.
   */
  async update(
    id: string,
    changes: { name?: string; client?: string; dueDate?: string | null; outcome?: string; link?: string; note?: string; status?: ProjectStatus },
  ): Promise<Project | undefined> {
    const next: Partial<Project> = {};
    if (changes.name !== undefined) {
      const name = line(changes.name, PROJECT_NAME_CHARS);
      if (!name) throw new Error('A project needs a name.');
      next.name = name;
    }
    if (changes.client !== undefined) next.client = line(changes.client, PROJECT_CLIENT_CHARS);
    if (changes.outcome !== undefined) next.outcome = line(changes.outcome, PROJECT_OUTCOME_CHARS);
    if (changes.note !== undefined) next.note = line(changes.note, 400);
    if (changes.dueDate !== undefined) next.dueDate = changes.dueDate || undefined;
    if (changes.link !== undefined) {
      if (!changes.link.trim()) next.link = undefined;
      else {
        const link = cleanLink(changes.link);
        if (!link) throw new Error('A link is an http or https address.');
        next.link = link;
      }
    }
    if (changes.status !== undefined) next.status = changes.status === 'active' ? undefined : changes.status;
    return patch(db.projects, id, next);
  },

  async setStatus(id: string, status: ProjectStatus): Promise<Project | undefined> {
    return projectRepo.update(id, { status });
  },

  /** Put away (or bring back). Its sessions stay. */
  async archive(id: string, on = true): Promise<Project | undefined> {
    return patch(db.projects, id, { archivedAt: on ? new Date().toISOString() : undefined });
  },

  /** Projects with their hours as of `today`, in `byNeed` order. Put away ones only with `archived`. */
  async list(today: string, opts: { archived?: boolean } = {}): Promise<ProjectWithTotals[]> {
    const projects = (await db.projects.toArray()).filter((p) => !!p.archivedAt === !!opts.archived);
    const sessions = projects.length ? await db.workSessions.where('projectId').anyOf(projects.map((p) => p.id)).toArray() : [];
    const by = new Map<string, WorkSession[]>();
    for (const s of sessions) by.set(s.projectId, [...(by.get(s.projectId) ?? []), s]);
    return projects.map((p) => totalsFor(p, by.get(p.id) ?? [], today)).sort(byNeed);
  },

  async addSession(draft: { projectId: string; date: string; minutes: number; text?: string; by?: WorkSession['by'] }): Promise<WorkSession> {
    const minutes = cleanMinutes(draft.minutes);
    if (minutes === undefined) throw new Error(`A session is 1 to ${SESSION_MAX_MINUTES} minutes.`);
    const text = line(draft.text, SESSION_TEXT_CHARS);
    const row = stamp<WorkSession>({
      projectId: draft.projectId,
      date: draft.date,
      minutes,
      ...(text ? { text } : {}),
      ...(draft.by ? { by: draft.by } : {}),
    });
    await db.workSessions.put(row);
    return row;
  },

  /** Change a session. Minutes out of range throw; an empty text clears it. */
  async updateSession(id: string, changes: { date?: string; minutes?: number; text?: string }): Promise<WorkSession | undefined> {
    const next: Partial<WorkSession> = {};
    if (changes.minutes !== undefined) {
      const minutes = cleanMinutes(changes.minutes);
      if (minutes === undefined) throw new Error(`A session is 1 to ${SESSION_MAX_MINUTES} minutes.`);
      next.minutes = minutes;
    }
    if (changes.date !== undefined) next.date = changes.date;
    if (changes.text !== undefined) next.text = line(changes.text, SESSION_TEXT_CHARS);
    return patch(db.workSessions, id, next);
  },

  /** Removes a session and returns it, so the screen can put it back. */
  async removeSession(id: string): Promise<WorkSession | undefined> {
    return db.transaction('rw', db.workSessions, async () => {
      const row = await db.workSessions.get(id);
      if (row) await db.workSessions.delete(id);
      return row;
    });
  },

  /** Puts a removed session back as it was (undo). */
  async restoreSession(row: WorkSession): Promise<void> {
    await db.workSessions.put(row);
  },

  /** A project's sessions, oldest first. */
  async forProject(projectId: string): Promise<WorkSession[]> {
    return (await db.workSessions.where('projectId').equals(projectId).toArray()).sort(bySession);
  },

  /** Sessions from `from` to `to`, both included, oldest first. */
  async between(from: string, to: string): Promise<WorkSession[]> {
    return (await db.workSessions.where('date').between(from, to, true, true).toArray()).sort(bySession);
  },
};
