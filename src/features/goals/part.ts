/** Goals as Claude sees them: what is settled about each goal (do, do not, recommendations), and how to advise on one. See console/partTypes.ts. */
import { db } from '@/data/db';
import { GOAL_NOTE_CHARS, goalNoteRepo, isOpen, noteKey } from '@/data/goalNoteRepo';
import { PILLAR_LABEL, type Goal, type GoalNote, type GoalNoteKind } from '@/data/types';
import type { AssistantPart, PartRun } from '@/features/console/partTypes';
import { matchName } from '@/features/console/match';
import { list, str, strings, type Raw } from '@/features/console/raw';
import { currentStage, stagesOf, stateText } from '@/features/programs/stages';
import { daysBetween, formatLongDate } from '@/lib/dates';
import { clip, goalNotesSummary, goalNotesText, newestAdvice, openOf } from './lib';

/** Lines one array may carry, and goals one call may touch. */
export const MAX_LINES = 5;
export const MAX_GOALS = 6;
/** Goals the context names. */
export const CONTEXT_GOALS = 6;
export const CONTEXT_CHARS = 900;

const s = { type: 'string' };
const lines = { type: 'array', items: s };

const FIELDS = {
  goalLines: {
    type: 'array',
    items: { type: 'object', properties: { goal: s, do: lines, dont: lines, advice: lines, close: lines, taken: lines }, required: ['goal'] },
  },
};

type Found = { kind: 'one'; goal: Goal } | { kind: 'problem'; text: string };

/** The goal a spoken title (or an id) means: active goals first, then any. Two equal matches are a problem, never a guess. */
async function findGoal(name: string): Promise<Found> {
  const goals = await db.goals.toArray();
  const byId = goals.find((g) => g.id === name);
  if (byId) return { kind: 'one', goal: byId };
  const active = goals.filter((g) => g.status === 'active');
  let m = matchName(active, (g) => g.title, name);
  if (m.kind === 'none') m = matchName(goals, (g) => g.title, name);
  if (m.kind === 'one') return { kind: 'one', goal: m.item };
  if (m.kind === 'many') return { kind: 'problem', text: `"${name}" could be ${m.names.map((n) => `"${n}"`).join(' or ')}; ask which, then send its full title.` };
  return { kind: 'problem', text: `No goal is called "${name}". His goals: ${goals.map((g) => g.title).join(', ') || 'none yet'}. A new goal goes through propose.` };
}

async function addLines(goal: Goal, kind: GoalNoteKind, texts: string[], run: PartRun): Promise<void> {
  for (const text of texts.slice(0, MAX_LINES)) {
    const same = (await goalNoteRepo.list(goal.id)).find((n) => n.kind === kind && noteKey(n.text) === noteKey(text));
    if (same && isOpen(same)) {
      run.problem(`"${clip(same.text, 60)}" is already on ${goal.title}; nothing was added twice.`);
      continue;
    }
    // He turned a recommendation down or already did it: say it again only in new words.
    if (same && kind === 'advice') {
      run.problem(`"${clip(same.text, 60)}" was ${same.outcome === 'done' ? 'already done' : 'turned down'} on ${goal.title}; do not suggest it again.`);
      continue;
    }
    const { note } = await goalNoteRepo.add({ goalId: goal.id, kind, text, from: kind === 'advice' ? 'claude' : 'you', date: run.date });
    run.keep(`${goal.title}, ${kind === 'do' ? 'do' : kind === 'dont' ? 'do not' : 'advice'}: ${clip(note.text, 80)}`);
  }
}

async function closeLines(goal: Goal, names: string[], outcome: 'done' | 'dropped', run: PartRun): Promise<void> {
  for (const name of names.slice(0, MAX_LINES)) {
    const all = await goalNoteRepo.open(goal.id);
    const pool = outcome === 'done' ? all.filter((n) => n.kind === 'advice') : all;
    const m = matchName(pool, (n) => n.text, name);
    if (m.kind === 'many') {
      run.problem(`"${name}" could be ${m.names.map((n) => `"${clip(n, 60)}"`).join(' or ')} on ${goal.title}; ask which.`);
      continue;
    }
    if (m.kind === 'none') {
      run.problem(`No open ${outcome === 'done' ? 'recommendation' : 'line'} on ${goal.title} matches "${name}".`);
      continue;
    }
    await goalNoteRepo.close(m.item.id, outcome);
    run.keep(`${goal.title}, ${outcome === 'done' ? 'did' : 'closed'}: ${clip(m.item.text, 80)}`);
  }
}

async function runPlan(input: Raw, run: PartRun): Promise<void> {
  const entries = list(input.goalLines);
  if (!entries.length) {
    if (input.goalLines !== undefined && input.goalLines !== null) run.problem('goalLines is a list of {goal, do, dont, advice, close, taken}; nothing in it could be read.');
    return;
  }
  for (const e of entries.slice(0, MAX_GOALS)) {
    const name = str(e.goal, 100);
    if (!name) {
      run.problem('A line for a goal came without the goal; say which goal.');
      continue;
    }
    const found = await findGoal(name);
    if (found.kind === 'problem') {
      run.problem(found.text);
      continue;
    }
    const { goal } = found;
    const get = (k: string) => strings(e[k], GOAL_NOTE_CHARS).slice(0, MAX_LINES);
    // Closing first, so a line moved to new words does not meet its old self.
    await closeLines(goal, get('close'), 'dropped', run);
    await closeLines(goal, get('taken'), 'done', run);
    await addLines(goal, 'do', get('do'), run);
    await addLines(goal, 'dont', get('dont'), run);
    await addLines(goal, 'advice', get('advice'), run);
  }
  if (entries.length > MAX_GOALS) run.problem(`Only the first ${MAX_GOALS} goals were read; send the rest in another call.`);
}

async function lookGoalNotes(input: Raw): Promise<string> {
  const name = str(input.name, 100) ?? str(input.query, 100);
  if (name) {
    const found = await findGoal(name);
    if (found.kind === 'problem') throw new Error(found.text);
    const notes = await goalNoteRepo.list(found.goal.id);
    return notes.length ? goalNotesText(found.goal, notes) : `"${found.goal.title}" has no lines yet.`;
  }
  const goals = (await db.goals.where('status').equals('active').toArray()).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.title.localeCompare(b.title));
  if (!goals.length) return 'No active goals.';
  const notes = await goalNoteRepo.list();
  return goals.map((g) => goalNotesSummary(g, notes.filter((n) => n.goalId === g.id))).join('\n');
}

const RULES = `When he talks about a goal, be specific to his situation and his data (look goalnotes or goal if unsure), never general. Say what to do and what to stop.
- Write what you settle at once with goalLines: his rules as do and dont, your suggestions as advice, at most three new ones at a time.
- Close what he took (taken) or turned down or retired (close).
- Never repeat advice that is open or that he dropped.
- A new goal, or a change to a goal itself, still goes through propose.`;

const NOTES = `plan also writes what is settled about a goal, at once, no yes needed. goalLines [{goal, do, dont, advice, close, taken}]: goal is its title in his words; do and dont are lines for his own rules; advice is your recommendations; close lists lines of any kind that no longer hold; taken lists recommendations he did. Each list: at most ${MAX_LINES} lines; name a line to close by its words. look goalnotes: name gives one goal's open lines and last closed advice; with no name, each active goal in a line.`;

const SPACE_RULES = `He is on the Goals screen to work on his goals. Lead with the goal on screen (see the note); with none open, ask which goal in one short question. Be concrete: what to do this week, what to stop, and a recommendation that fits his data, up to three at a time. Save every line you settle at once with goalLines (his rules as do and dont, your suggestions as advice) and say in a few words what you saved. Close lines he took or turned down. Ask at most one question at a time. Never repeat advice that is open or that he dropped. A change to the goal itself goes through propose.`;

/** The goal a path like `/goals/<id>` opens. */
export function goalIdOf(pathname: string): string | undefined {
  const m = /^\/goals\/([^/]+)\/?$/.exec(pathname);
  return m ? decodeURIComponent(m[1]!) : undefined;
}

async function noteFor(pathname: string, at: { date: string }): Promise<string | undefined> {
  const id = goalIdOf(pathname);
  const goal = id ? await db.goals.get(id) : undefined;
  if (!goal) {
    const active = (await db.goals.where('status').equals('active').toArray()).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.title.localeCompare(b.title));
    return active.length ? `Active goals: ${active.map((g) => g.title).join('; ')}.` : 'No goals yet.';
  }
  const [milestones, notes] = await Promise.all([db.milestones.where('goalId').equals(goal.id).toArray(), goalNoteRepo.list(goal.id)]);
  const out = [`On screen: the goal "${goal.title}" (${PILLAR_LABEL[goal.pillar]}${goal.status === 'active' ? '' : `, ${goal.status}`}).`];
  if (goal.why.trim()) out.push(`Why: ${clip(goal.why.trim(), 160)}`);
  if (goal.targetDate) {
    const left = daysBetween(at.date, goal.targetDate);
    out.push(`Target: ${formatLongDate(goal.targetDate)}, ${left >= 0 ? `${left} days left` : `${-left} days past`}.`);
  }
  const stages = stagesOf(milestones);
  if (stages.length) {
    const cur = currentStage(milestones, at.date);
    out.push(cur ? `Stage ${cur.n} of ${stages.length}: ${cur.stage.title}, ${stateText(cur.stage, at.date)}${cur.stage.focus ? `. Focus: ${clip(cur.stage.focus, 100)}` : ''}.` : `All ${stages.length} stages done.`);
  } else if (milestones.length) {
    out.push(`Milestones: ${milestones.filter((m) => m.doneAt).length} of ${milestones.length} done; next: ${milestones.filter((m) => !m.doneAt).slice(0, 2).map((m) => m.title).join('; ') || 'none'}.`);
  }
  for (const [kind, head] of [['do', 'Do'], ['dont', 'Do not'], ['advice', 'Open advice']] as const) {
    const open = openOf(notes, kind);
    if (open.length) out.push(`${head}: ${open.map((n) => clip(n.text, 80)).join('; ')}`);
  }
  return out.join('\n');
}

async function context(): Promise<string | undefined> {
  const goals = await db.goals.where('status').equals('active').toArray();
  if (!goals.length) return undefined;
  const notes = (await goalNoteRepo.list()).filter(isOpen);
  const rows: { at: string; line: string }[] = [];
  for (const g of goals) {
    const own = notes.filter((n: GoalNote) => n.goalId === g.id);
    if (!own.length) continue;
    const advice = newestAdvice(own);
    rows.push({
      at: own.map((n) => n.createdAt).sort().at(-1)!,
      line: `- ${g.title}: ${openOf(own, 'do').length} do, ${openOf(own, 'dont').length} do not${advice ? `; newest advice: "${clip(advice.text, 70)}"` : ''}`,
    });
  }
  if (!rows.length) return undefined;
  rows.sort((a, b) => b.at.localeCompare(a.at));
  const out = ['## Goals: what is settled'];
  for (const r of rows.slice(0, CONTEXT_GOALS)) {
    if (out.join('\n').length + r.line.length + 1 > CONTEXT_CHARS) break;
    out.push(r.line);
  }
  return out.join('\n');
}

export const goalsPart: AssistantPart = {
  id: 'goals',
  shelf: { label: 'Goals', path: '/goals' },
  fields: { plan: FIELDS },
  run: { plan: runPlan },
  looks: { goalnotes: lookGoalNotes },
  screens: { goals_page: { path: '/goals', label: 'Goals' } },
  toolNotes: NOTES,
  rules: { title: 'Goals', body: RULES },
  context,
  space: { path: '/goals', label: 'the Goals screen', pace: 'steady', rules: SPACE_RULES, note: (pathname, at) => noteFor(pathname, at) },
  examples: {
    async setup() {
      const { stamp } = await import('@/data/repo');
      await db.goals.put(stamp<Goal>({ pillar: 'BODY', title: 'Save for a laptop', why: 'Work without the old machine.', status: 'active' }));
    },
    plan: {
      goalLines: [{ goal: 'laptop', do: ['Put 2000 aside each week'], dont: ['No new gadgets before March'], advice: ['Sell the old phone'], close: ['No new gadgets before March'], taken: ['old phone'] }],
    },
    looks: [{ what: 'goalnotes' }, { what: 'goalnotes', name: 'laptop' }],
  },
};
