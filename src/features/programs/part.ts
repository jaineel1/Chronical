/** What Claude knows and is told about programs (goals with stages). See console/partTypes.ts. */
import { db } from '@/data/db';
import { pageRepo } from '@/data/pageRepo';
import { profileRepo } from '@/data/repo';
import { trackerRepo } from '@/data/trackerRepo';
import type { Goal, Milestone, Tracker } from '@/data/types';
import type { AssistantPart } from '@/features/console/partTypes';
import { dayLabel, dayName, paceShort, withUnit } from '@/features/trackers/lib/format';
import { RECENT_DAYS, builtinFor, findByName, summarize, virtualTracker } from '@/features/trackers/lib/load';
import { addDays, daysBetween } from '@/lib/dates';
import { endText, stageDay, stageLength, stageState, stagesOf } from './stages';

/** Programs shown in the context. */
export const CONTEXT_PROGRAMS = 3;
/** The context stays under this, whatever the programs hold. */
export const CONTEXT_CHARS = 900;
const FOCUS_IN_CONTEXT = 90;

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** The tracker a goal names, as the trackers screen knows it: a tracker of that name, or a day-log series. */
export async function resolveTracker(name: string | undefined): Promise<Tracker | undefined> {
  if (!name) return undefined;
  const active = await trackerRepo.list();
  const m = findByName(active, (t) => t.name, name);
  if (m.kind === 'one') return m.item;
  if (m.kind === 'many') return undefined;
  const b = builtinFor(name);
  return b ? (active.find((t) => t.source === b.source) ?? virtualTracker(b)) : undefined;
}

/** "measured by Weight: 72.1 kg yesterday, on pace for 68 kg", or undefined when the name does not resolve. */
async function trackerLine(goal: Goal, today: string, noMoney: boolean): Promise<string | undefined> {
  const t = await resolveTracker(goal.tracker);
  if (!t || (noMoney && t.area === 'money')) return undefined;
  const readings = await trackerRepo.readings(t, { from: addDays(today, -RECENT_DAYS), to: today });
  const s = summarize(t, readings, today);
  const bits = [s.last ? `${withUnit(s.last.value, t.unit)} ${dayLabel(s.last.date, today)}` : 'no readings yet'];
  const pace = paceShort(s.pace, t.unit);
  if (pace) bits.push(pace.charAt(0).toLowerCase() + pace.slice(1));
  return `measured by ${t.name}: ${bits.join(', ')}`;
}

/** Where a program stands today, in one line for Claude. */
async function programLine(goal: Goal, milestones: Milestone[], today: string, noMoney: boolean): Promise<string> {
  const stages = stagesOf(milestones);
  const of = stages.length;
  const parts: string[] = [];
  const states = stages.map((s) => stageState(s, today));
  stages.forEach((s, i) => {
    if (states[i] === 'ended' && s.dueDate) parts.push(`stage ${i + 1} ${endText(s.dueDate, today)} and is not closed`);
  });
  const run = states.indexOf('running');
  if (run >= 0) {
    const s = stages[run]!;
    const focus = s.focus ? `: ${clip(s.focus, FOCUS_IN_CONTEXT)}` : '';
    const span = s.dueDate ? `, day ${stageDay({ from: s.from!, dueDate: s.dueDate }, today)} of ${stageLength({ from: s.from!, dueDate: s.dueDate })}, ends ${dayName(s.dueDate)}` : '';
    parts.push(`stage ${run + 1} of ${of}, ${s.title}${focus}${span}`);
  }
  const next = states.indexOf('coming');
  if (next >= 0) {
    const s = stages[next]!;
    const lead = run < 0 ? 'between stages; next ' : 'next ';
    parts.push(`${lead}stage ${next + 1}, ${s.title}, starts ${dayName(s.from!)} (in ${daysBetween(today, s.from!)} days)`);
  }
  if (states.every((x) => x === 'done')) parts.push(`all ${of} stage${of === 1 ? '' : 's'} done`);
  const tracker = await trackerLine(goal, today, noMoney);
  if (tracker) parts.push(tracker);
  if (goal.page && (await pageRepo.byTitle(goal.page))) parts.push(`method in the page ${goal.page}`);
  return `- ${goal.title}: ${parts.join('; ')}.`;
}

async function context(at: { date: string }): Promise<string | undefined> {
  const goals = await db.goals.where('status').equals('active').toArray();
  if (!goals.length) return undefined;
  const milestones = await db.milestones.where('goalId').anyOf(goals.map((g) => g.id)).toArray();
  const byGoal = new Map<string, Milestone[]>();
  for (const m of milestones) byGoal.set(m.goalId, [...(byGoal.get(m.goalId) ?? []), m]);
  const programs = goals.filter((g) => stagesOf(byGoal.get(g.id) ?? []).length > 0);
  if (!programs.length) return undefined;
  // The ones with work open first (a stage ended and not closed, or running), then the next to start.
  const rank = (g: Goal) => {
    const states = stagesOf(byGoal.get(g.id) ?? []).map((s) => stageState(s, at.date));
    return states.includes('ended') ? 0 : states.includes('running') ? 1 : states.includes('coming') ? 2 : 3;
  };
  programs.sort((a, b) => rank(a) - rank(b) || a.createdAt.localeCompare(b.createdAt));
  const noMoney = (await profileRepo.get())?.settings.excludeMoney === true;
  const lines = ['## Programs'];
  const shown = programs.slice(0, CONTEXT_PROGRAMS);
  for (const g of shown) {
    const line = await programLine(g, byGoal.get(g.id) ?? [], at.date, noMoney);
    const rest = programs.length - shown.length;
    const tail = rest ? `\n- and ${rest} more: look goal for each.` : '';
    if (lines.join('\n').length + line.length + 1 + tail.length > CONTEXT_CHARS) break;
    lines.push(line);
  }
  if (programs.length > lines.length - 1) lines.push(`- and ${programs.length - (lines.length - 1)} more: look goal for each.`);
  return lines.join('\n');
}

const RULES = `- Something that needs weeks (a cut, exam prep, a client pipeline, a skill) is a program: a goal with three to five stages, each with dates and one focus he can hold in his head, a page with the method, and a tracker that measures it. Propose the whole thing at once (add_goal with page and tracker, then each stage as add_milestone with from, dueDate and focus) and ask for one yes. Once he agrees, write the page with remember.
- At most two programs at a time. A third waits, or replaces one: say which.
- Size the stages from what he really finishes ("What actually gets done") and from what is coming up, not from an ideal week.
- In every talk, know the stage (see "Programs"). Ask about this stage's focus and nothing later. Do not re-plan a program because of one bad day.
- When a stage reaches its end, say what the numbers show (the tracker, routines done, promises kept), then propose one of three: close it and begin the next, extend it by a stated number of days, or change the plan. Never close a stage without his yes.
- When life changes (illness, exams, a deadline), re-stage: move the dates, shrink the focus, and say what slips. Stopping a program is allowed: name what was learned and park the goal.
- In what he reads, say "program" and "stage", never "milestone" for a stage.`;

export const programsPart: AssistantPart = {
  id: 'programs',
  shelf: { label: 'Programs', path: '/journey' },
  rules: { title: 'Programs', body: RULES },
  context,
};
