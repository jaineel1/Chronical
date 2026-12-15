/**
 * Work, as Claude sees it: projects filed or changed by name (`plan.projects`), time he says he put in
 * (`log.work`, a session for today), a look at the projects and their sessions, and the active projects
 * with their due dates and hours this week in every prompt. Hours come only from him; a link is stored
 * and shown, never fetched.
 */
import {
  PROJECT_CLIENT_CHARS,
  PROJECT_NAME_CHARS,
  PROJECT_OUTCOME_CHARS,
  SESSION_MAX_MINUTES,
  SESSION_TEXT_CHARS,
  cleanLink,
  cleanMinutes,
  projectRepo,
  statusOf,
  type ProjectWithTotals,
} from '@/data/projectRepo';
import { pushRepo, summarise } from '@/data/pushRepo';
import type { Project, WorkSession } from '@/data/types';
import type { AssistantPart, PartRun } from '@/features/console/partTypes';
import { matchName, type Match } from '@/features/console/match';
import { dayKeyOf, given, list, str, type Raw } from '@/features/console/raw';
import { dayName } from '@/features/trackers/lib/format';
import { addDays, daysBetween } from '@/lib/dates';
import { dueText, hoursText, sessionText, statusSaid } from './lib';

/** Entries one call carries at most, per field. */
export const MAX_ENTRIES = 12;
export const CONTEXT_MAX = 900;
/** The share of it the project lines may take; what was pushed gets the rest. */
export const PROJECT_LINES_MAX = 500;
/** How much of a push day's commit subjects the prompt carries. */
export const PUSH_CONTEXT_CHARS = 220;
/** Push days one look lists. */
export const LOOK_MAX_PUSHES = 14;
/** A project due within this many days with under `LOW_WEEK_MINUTES` this week is named first. */
export const NEAR_DAYS = 14;
export const LOW_WEEK_MINUTES = 120;
/** The same session sent again within this many minutes is kept once. */
const SAME_MINUTES = 15;
/** Sessions one look lists, the latest kept. */
export const LOOK_MAX_SESSIONS = 40;

export const WORK_RULES =
  'A project is ongoing work with an outcome (a client site, a module, a side build); not a to-do, not a goal. File or change one with projects, by name. Log time with work only when he says how long, or a start and an end (count the minutes yourself); never estimate hours. A link is shown and stored, never opened or fetched. Name the project that is due soon with little time this week. Pushed code is commits read from his GitHub repository: what was built, never hours.';

export const WORK_SPACE_RULES =
  'He has his work open. Short answers, hours first. When he says what he did and for how long, log it with work against the project by name; a start and an end count, a guess does not. Read before you answer about hours (look work). When he asks what to work on, put the nearest due date with the fewest hours this week first and say why in one line. Change due dates, status and outcomes with projects.';

const s = { type: 'string' };
const FIELDS_PLAN = {
  projects: {
    type: 'array',
    items: { type: 'object', properties: { name: s, client: s, dueDate: s, outcome: s, status: s } },
  },
};
const FIELDS_LOG = {
  work: {
    type: 'array',
    items: { type: 'object', properties: { project: s, minutes: { type: 'integer' }, text: s }, required: ['project', 'minutes'] },
  },
};

/** A project by spoken name: those not put away first, then those put away. */
async function findProject(name: string): Promise<Match<Project>> {
  const all = await projectRepo.all();
  const live = matchName(all.filter((p) => !p.archivedAt), (p) => p.name, name);
  if (live.kind !== 'none') return live;
  return matchName(all.filter((p) => !!p.archivedAt), (p) => p.name, name);
}

function clears(v: unknown): boolean {
  return typeof v === 'string' && ['none', 'clear', 'no date', 'no due date'].includes(v.trim().toLowerCase());
}

async function runProjects(input: Raw, run: PartRun): Promise<void> {
  if (!given(input.projects)) return;
  const entries = list(Array.isArray(input.projects) ? input.projects : [input.projects]);
  if (!entries.length) {
    run.problem('projects is a list of objects, each with a name; nothing was filed.');
    return;
  }
  if (entries.length > MAX_ENTRIES) run.problem(`projects takes at most ${MAX_ENTRIES} entries a call; the first ${MAX_ENTRIES} were read.`);
  for (const e of entries.slice(0, MAX_ENTRIES)) {
    const name = str(e.name, PROJECT_NAME_CHARS);
    if (!name) {
      run.problem('A project entry had no name; it was skipped.');
      continue;
    }
    const changes: Parameters<typeof projectRepo.update>[1] = {};
    const said: string[] = [];
    const dueRaw = given(e.dueDate) ? e.dueDate : e.due;
    if (given(dueRaw)) {
      const due = clears(dueRaw) ? null : dayKeyOf(dueRaw, run.date);
      if (due === undefined) run.problem(`The due date ${String(dueRaw).slice(0, 20)} for ${name} is not a day (YYYY-MM-DD); it was left as it was.`);
      else {
        changes.dueDate = due;
        said.push(due ? `due ${dayName(due)}` : 'no due date');
      }
    }
    if (given(e.client)) {
      const client = str(e.client, PROJECT_CLIENT_CHARS);
      if (client) {
        changes.client = client;
        said.push(`for ${client}`);
      }
    }
    if (given(e.outcome)) {
      const outcome = str(e.outcome, PROJECT_OUTCOME_CHARS);
      if (outcome) {
        changes.outcome = outcome;
        said.push('outcome set');
      }
    }
    if (given(e.link)) {
      const link = cleanLink(str(e.link, 400));
      if (!link) run.problem(`The link ${String(e.link).slice(0, 60)} for ${name} is not an http or https address; it was not kept.`);
      else {
        changes.link = link;
        said.push('link kept');
      }
    }
    if (given(e.status)) {
      const status = statusSaid(str(e.status, 20));
      if (!status) run.problem(`Status is active, paused or done; ${String(e.status).slice(0, 20)} for ${name} was not read.`);
      else {
        changes.status = status;
        said.push(status);
      }
    }

    const found = await findProject(name);
    if (found.kind === 'many') {
      run.problem(`"${name}" could be ${found.names.join(' or ')}; ask him which, nothing was changed for it.`);
      continue;
    }
    if (found.kind === 'one') {
      let p = found.item;
      if (p.archivedAt) p = (await projectRepo.archive(p.id, false)) ?? p;
      if (!Object.keys(changes).length) {
        run.problem(`${p.name} is already a project${found.item.archivedAt ? ' (brought back)' : ''}; nothing in this entry changes it.`);
        continue;
      }
      await projectRepo.update(p.id, changes);
      run.keep(`${p.name}: ${said.join(', ')}`);
      continue;
    }
    const row = await projectRepo.add({
      name,
      client: changes.client,
      dueDate: changes.dueDate ?? undefined,
      outcome: changes.outcome,
      link: changes.link,
      status: changes.status,
    });
    run.keep(`New project: ${row.name}${said.length ? `, ${said.join(', ')}` : ''}`);
  }
}

function sameAs(w: WorkSession, d: { minutes: number; text?: string }): boolean {
  const mins = (Date.now() - new Date(w.createdAt).getTime()) / 60_000;
  return w.by === 'claude' && mins >= 0 && mins <= SAME_MINUTES && w.minutes === d.minutes && (w.text ?? '') === (d.text ?? '');
}

async function runWork(input: Raw, run: PartRun): Promise<void> {
  if (!given(input.work)) return;
  const entries = list(Array.isArray(input.work) ? input.work : [input.work]);
  if (!entries.length) {
    run.problem('work is a list of objects with project and minutes; nothing was kept.');
    return;
  }
  if (entries.length > MAX_ENTRIES) run.problem(`work takes at most ${MAX_ENTRIES} entries a call; the first ${MAX_ENTRIES} were read.`);
  for (const e of entries.slice(0, MAX_ENTRIES)) {
    const name = str(e.project, PROJECT_NAME_CHARS);
    if (!name) {
      run.problem('A work entry had no project; say which project the time was for.');
      continue;
    }
    const minutes = cleanMinutes(e.minutes);
    const text = str(e.text, SESSION_TEXT_CHARS);
    if (minutes === undefined) {
      run.problem(`${String(e.minutes ?? 'nothing').slice(0, 20)} is not 1 to ${SESSION_MAX_MINUTES} minutes; the time for ${name} was not kept. Ask him how long.`);
      continue;
    }
    const found = await findProject(name);
    if (found.kind === 'many') {
      run.problem(`"${name}" could be ${found.names.join(' or ')}; ask him which, the time was not kept.`);
      continue;
    }
    if (found.kind === 'none') {
      run.problem(`No project is called "${name}"; file it with projects first (a project is ongoing work with an outcome), then log the time.`);
      continue;
    }
    const p = found.item;
    const that = (await projectRepo.forProject(p.id)).filter((w) => w.date === run.date);
    const same = that.find((w) => sameAs(w, { minutes, text }));
    if (same) {
      run.keep(`Already kept: ${p.name}, ${sessionText(same.minutes)}`);
      continue;
    }
    await projectRepo.addSession({ projectId: p.id, date: run.date, minutes, text, by: 'claude' });
    const week = (await projectRepo.list(run.date, { archived: !!p.archivedAt })).find((x) => x.project.id === p.id)?.weekMinutes ?? minutes;
    run.keep(`${p.name}, ${sessionText(minutes)}${text ? `: ${text}` : ''} (${hoursText(week)} this week)`);
  }
}

function projectLine(t: ProjectWithTotals, today: string): string {
  const p = t.project;
  const bits = [
    p.client ? `for ${p.client}` : undefined,
    statusOf(p) !== 'active' ? statusOf(p) : undefined,
    dueText(p, today),
    `${hoursText(t.weekMinutes)} this week`,
    `${hoursText(t.totalMinutes)} total`,
  ].filter(Boolean);
  return `${p.name}: ${bits.join(', ')}`;
}

/** The active project due within 14 days (or late) with under 2 hours this week, the nearest due first. */
export function needsTime(list: readonly ProjectWithTotals[], today: string): ProjectWithTotals | undefined {
  return list
    .filter((t) => statusOf(t.project) === 'active' && t.project.dueDate && daysBetween(today, t.project.dueDate) <= NEAR_DAYS && t.weekMinutes < LOW_WEEK_MINUTES)
    .sort((a, b) => a.project.dueDate!.localeCompare(b.project.dueDate!))[0];
}

async function lookWork(input: Raw, at: { date: string }): Promise<string> {
  const today = at.date;
  const name = str(input.name, PROJECT_NAME_CHARS) ?? str(input.query, PROJECT_NAME_CHARS);
  if (name) {
    const found = await findProject(name);
    if (found.kind === 'many') throw new Error(`"${name}" could be ${found.names.join(' or ')}; look again with the full name.`);
    if (found.kind === 'one') {
      const p = found.item;
      const t = (await projectRepo.list(today, { archived: !!p.archivedAt })).find((x) => x.project.id === p.id);
      const sessions = await projectRepo.forProject(p.id);
      const shown = sessions.slice(-LOOK_MAX_SESSIONS);
      return [
        t ? projectLine(t, today) : p.name,
        ...(p.outcome ? [`Outcome: ${p.outcome}`] : []),
        ...(p.link ? [`Link: ${p.link}`] : []),
        `Weeks, oldest first: ${(t?.weeks ?? []).map(hoursText).join(', ')}`,
        sessions.length ? `Sessions${shown.length < sessions.length ? ` (the latest ${shown.length} of ${sessions.length})` : ''}:` : 'No sessions yet.',
        ...shown.map((w) => `- ${dayName(w.date)}: ${sessionText(w.minutes)}${w.text ? `, ${w.text}` : ''}`),
        ...(await pushLines(p, today)),
      ].join('\n');
    }
  }
  const all = await projectRepo.list(today);
  if (!all.length) return name ? `No project is called "${name}", and there are no projects yet.` : 'No projects yet.';
  const from = addDays(today, -6);
  const recent = await projectRepo.between(from, today);
  const names = new Map(all.map((t) => [t.project.id, t.project.name]));
  return [
    ...(name ? [`No project is called "${name}"; every project:`] : []),
    ...all.map((t) => `- ${projectLine(t, today)}`),
    recent.length ? 'Last 7 days:' : 'No sessions in the last 7 days.',
    ...recent.slice(-LOOK_MAX_SESSIONS).map((w) => `- ${dayName(w.date)}: ${names.get(w.projectId) ?? 'a project put away'}, ${sessionText(w.minutes)}${w.text ? `, ${w.text}` : ''}`),
  ].join('\n');
}

const commitsText = (n: number) => `${n} ${n === 1 ? 'commit' : 'commits'}`;

/** A project's push days for a look: the last `LOOK_MAX_PUSHES`, newest first. */
async function pushLines(p: Project, today: string): Promise<string[]> {
  const all = await pushRepo.forProject(p.id);
  if (!all.length) return p.repo ? [`Pushed code (${p.repo}): none on file yet.`] : [];
  const sum = summarise(all, today);
  return [
    `Pushed code (${p.repo ?? all.at(-1)!.repo}), ${commitsText(sum.week)} in the last 7 days:`,
    ...all.slice(-LOOK_MAX_PUSHES).reverse().map((d) => `- ${dayName(d.date)}: ${commitsText(d.commits)}${d.text ? `: ${d.text}` : ''}`),
  ];
}

/** Active projects with days to their due date and hours this week; the one that needs time named first. */
export async function workContext(at: { date: string; now: Date }): Promise<string | undefined> {
  const active = (await projectRepo.list(at.date)).filter((t) => statusOf(t.project) === 'active');
  if (!active.length) return undefined;
  const need = needsTime(active, at.date);
  const lines = ['## Work'];
  if (need) lines.push(`Needs time: ${need.project.name}, ${dueText(need.project, at.date)}, ${hoursText(need.weekMinutes)} this week.`);
  for (const t of active) {
    const next = `- ${projectLine(t, at.date)}`;
    if ([...lines, next].join('\n').length > PROJECT_LINES_MAX) break;
    lines.push(next);
  }
  // What was pushed to each project's repository lately: the last push day in its own words.
  const pushes = await pushRepo.between(addDays(at.date, -13), at.date);
  for (const t of active) {
    const mine = pushes.filter((d) => d.projectId === t.project.id);
    if (!mine.length) continue;
    const sum = summarise(mine, at.date);
    const last = mine.at(-1)!;
    const next = `Pushed code, ${t.project.name}: ${commitsText(sum.week)} in 7 days; last ${dayName(last.date)}, ${commitsText(last.commits)}${last.text ? `: ${last.text.slice(0, PUSH_CONTEXT_CHARS)}` : ''}`;
    if ([...lines, next].join('\n').length > CONTEXT_MAX) break;
    lines.push(next);
  }
  return lines.join('\n').slice(0, CONTEXT_MAX);
}

/** What the Work screen shows: the list, or the project open. */
export async function workNote(pathname: string, at: { date: string }): Promise<string | undefined> {
  const id = pathname.replace(/^\/work\/?/, '').split('/')[0];
  const all = [...(await projectRepo.list(at.date)), ...(await projectRepo.list(at.date, { archived: true }))];
  if (id) {
    const t = all.find((x) => x.project.id === id);
    if (t) return `He has the project ${projectLine(t, at.date)} open.`;
  }
  const active = all.filter((t) => !t.project.archivedAt && statusOf(t.project) === 'active');
  return `He is looking at his projects: ${active.length} active, ${hoursText(active.reduce((a, t) => a + t.weekMinutes, 0))} this week across them.`;
}

export const workPart: AssistantPart = {
  id: 'work',
  shelf: { label: 'Work', path: '/work' },
  fields: { plan: FIELDS_PLAN, log: FIELDS_LOG },
  run: { plan: runProjects, log: runWork },
  looks: { work: lookWork },
  screens: { work: { path: '/work', label: 'Work' } },
  describe: {
    log: 'work: time he said he put into a project today, in minutes.',
    look: 'work: projects, hours per week and sessions; name one for its sessions.',
  },
  toolNotes:
    'plan: projects files or changes projects by name, each with client, dueDate (YYYY-MM-DD or none), outcome (what done means), status (active, paused or done) and, when he gives one, link (an http address, never fetched). log: work adds sessions for today, each with project (its name), minutes (1 to 960, only what he said) and text (what got done). look with what work reads projects and hours; give name for one project.',
  rules: { title: 'Work', body: WORK_RULES },
  context: workContext,
  space: { path: '/work', label: 'the Work screen', rules: WORK_SPACE_RULES, note: workNote, pace: 'steady' },
  examples: {
    setup: async () => {
      await projectRepo.add({ name: 'Clinic site' });
    },
    plan: { projects: [{ name: 'Clinic site', client: 'Bloomsberg', dueDate: 'tomorrow', outcome: 'Live with booking form', status: 'active', link: 'https://example.com' }] },
    log: { work: [{ project: 'Clinic site', minutes: 90, text: 'Booking form' }] },
    looks: [{ what: 'work' }, { what: 'work', name: 'Clinic site' }],
  },
};
