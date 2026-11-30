/**
 * The to-do list as Claude sees it: plan.todos adds what he must do with no clock time, log.todosDone
 * ticks it, look todos reads the list, and the most urgent ones ride in every prompt. See partTypes.ts.
 */
import { datedRepo } from '@/data/datedRepo';
import { profileRepo } from '@/data/repo';
import { TODO_LIST_CHARS, TODO_TEXT_CHARS, cleanList, todoKey, todoRepo } from '@/data/todoRepo';
import type { Todo } from '@/data/types';
import type { AssistantPart, PartRun } from '@/features/console/partTypes';
import { matchName } from '@/features/console/match';
import { dayKeyOf, given, list, ranged, str, strings, type Raw } from '@/features/console/raw';
import { addDays } from '@/lib/dates';
import { stripMoney } from '@/lib/prompt/shared';
import { PRIORITY_WORD, dueWords, groupsOf, isPressing, promptLine } from './lib';

/** Entries one call may carry, across both fields. */
export const MAX_ENTRIES = 20;
/** Open to-dos the context block lists. */
export const CONTEXT_ITEMS = 5;
export const CONTEXT_MAX = 600;
/** Lines one look lists. */
export const LOOK_MAX = 80;

const s = { type: 'string' };
const FIELDS_PLAN = {
  todos: {
    type: 'array',
    items: { type: 'object', properties: { text: s, due: s, list: s, priority: { type: 'integer' } }, required: ['text'] },
  },
};
const FIELDS_LOG = { todosDone: { type: 'array', items: s } };

async function hideMoney(): Promise<boolean> {
  return (await profileRepo.get())?.settings.excludeMoney === true;
}

function words(t: Todo, noMoney: boolean): string {
  return noMoney ? stripMoney(t.text).trim() || 'a to-do about money' : t.text;
}

function what(t: Todo, today: string): string {
  const bits = [t.list, dueWords(t, today), t.priority && t.priority !== 2 ? PRIORITY_WORD[t.priority] : undefined].filter(Boolean);
  return `${t.text}${bits.length ? `, ${bits.join(', ')}` : ''}`;
}

async function fileTodos(entries: Raw[], run: PartRun): Promise<void> {
  for (const e of entries) {
    const text = str(e.text, TODO_TEXT_CHARS);
    if (!text) {
      run.problem('A to-do came without its words; say what it is.');
      continue;
    }
    let due: string | null | undefined;
    if (given(e.due)) {
      due = String(e.due).trim().toLowerCase() === 'none' ? null : dayKeyOf(e.due, run.date);
      if (due === undefined) {
        run.problem(`"${text}" was not added: "${String(e.due).slice(0, 30)}" is not a day. Use today, tomorrow or YYYY-MM-DD, or leave due out.`);
        continue;
      }
    }
    let priority: number | undefined;
    if (given(e.priority)) {
      priority = ranged(e.priority, 1, 3);
      if (priority === undefined) {
        run.problem(`"${text}" was not added: priority is 1 (must), 2 or 3 (whenever).`);
        continue;
      }
      priority = Math.round(priority);
    }
    const listName = cleanList(str(e.list, TODO_LIST_CHARS));

    const key = todoKey(text);
    const dated = (await datedRepo.list({ open: true })).find((d) => todoKey(d.text) === key);
    if (dated) {
      run.problem(`"${text}" is already in Coming up for ${dated.date}; it was not added as a to-do too.`);
      continue;
    }

    const { todo, added } = await todoRepo.add({ text, due: due ?? undefined, list: listName, priority, by: 'claude' });
    if (added) {
      run.keep(what(todo, run.date));
      continue;
    }
    let next: Todo | undefined = todo;
    const changed: string[] = [];
    if (due !== undefined && (due ?? undefined) !== todo.due) {
      next = await todoRepo.setDue(todo.id, due ?? undefined);
      changed.push(due ? (dueWords(next!, run.date) ?? '') : 'no due day');
    }
    if (listName && listName !== todo.list) {
      next = await todoRepo.setList(todo.id, listName);
      changed.push(`on ${listName}`);
    }
    if (priority !== undefined && priority !== (todo.priority ?? 2)) {
      next = await todoRepo.setPriority(todo.id, priority);
      changed.push(PRIORITY_WORD[priority] ?? '');
    }
    if (!changed.length) run.problem(`"${todo.text}" is already on the to-do list; nothing in this entry changes it.`);
    else run.keep(`${next?.text ?? todo.text}, now ${changed.filter(Boolean).join(', ')}`);
  }
}

async function tickTodos(names: string[], run: PartRun): Promise<void> {
  for (const name of names) {
    const m = matchName(await todoRepo.open(), (t) => t.text, name);
    if (m.kind === 'many') {
      run.problem(`"${name}" could be ${m.names.map((n) => `"${n}"`).join(' or ')}; ask which.`);
      continue;
    }
    if (m.kind === 'none') {
      const d = matchName(await todoRepo.done(50), (t) => t.text, name);
      run.problem(d.kind === 'one' ? `"${d.item.text}" is already done.` : `No open to-do is called "${name}".`);
      continue;
    }
    await todoRepo.setDone(m.item.id, true, run.now.toISOString());
    run.keep(`${m.item.text}, done`);
  }
}

function capped<T>(xs: T[], room: { left: number }): T[] {
  const kept = xs.slice(0, Math.max(0, room.left));
  room.left -= kept.length;
  return kept;
}

async function runPlan(input: Raw, run: PartRun): Promise<void> {
  if (!given(input.todos)) return;
  const entries = list(input.todos);
  if (!entries.length) {
    run.problem('todos is a list of objects with text; nothing in it could be read.');
    return;
  }
  await fileTodos(entries.slice(0, MAX_ENTRIES), run);
  if (entries.length > MAX_ENTRIES) run.problem(`Only the first ${MAX_ENTRIES} to-dos were read; send the other ${entries.length - MAX_ENTRIES} in another call.`);
}

async function runLog(input: Raw, run: PartRun): Promise<void> {
  if (!given(input.todosDone)) return;
  const names = strings(input.todosDone, TODO_TEXT_CHARS);
  if (!names.length) {
    run.problem('todosDone is a list of to-do names; nothing in it could be read.');
    return;
  }
  const room = { left: MAX_ENTRIES };
  await tickTodos(capped(names, room), run);
  if (names.length > MAX_ENTRIES) run.problem(`Only the first ${MAX_ENTRIES} to-dos were ticked; send the rest in another call.`);
}

async function lookTodos(input: Raw, at: { date: string }): Promise<string> {
  const today = at.date;
  const noMoney = await hideMoney();
  const open = await todoRepo.open();
  const done = str(input.query)?.toLowerCase() === 'all' ? await todoRepo.done(30) : await todoRepo.doneSince(addDays(today, -6));
  const lines: string[] = [`To-do: ${open.length} open, ${open.filter((t) => isPressing(t, today)).length} due today or late.`];
  let n = 0;
  for (const g of groupsOf(open, today)) {
    if (n >= LOOK_MAX) break;
    lines.push(`${g.title}:`);
    for (const t of g.items) {
      if (n++ >= LOOK_MAX) break;
      lines.push(promptLine(g.id === 'late' ? t : { ...t, list: undefined }, today, words(t, noMoney)));
    }
  }
  if (n >= LOOK_MAX && open.length > LOOK_MAX) lines.push(`(${open.length - LOOK_MAX} more not listed.)`);
  if (done.length) lines.push(`Done${str(input.query)?.toLowerCase() === 'all' ? ' (latest 30)' : ' in the last 7 days'}: ${done.map((t) => words(t, noMoney)).join('; ')}.`);
  return lines.join('\n');
}

/** The block for the prompt: counts, then the most urgent open ones. */
export async function todosContext(at: { date: string; now: Date }): Promise<string | undefined> {
  const open = await todoRepo.open();
  if (!open.length) return undefined;
  const today = at.date;
  const noMoney = await hideMoney();
  const pressing = open.filter((t) => isPressing(t, today)).length;
  const lists = [...new Set(open.map((t) => t.list).filter(Boolean))];
  const lines = [
    '## To-do',
    `${open.length} open${pressing ? `, ${pressing} due today or late` : ''}${lists.length ? `; lists: ${lists.join(', ')}` : ''}.`,
    ...open.slice(0, CONTEXT_ITEMS).map((t) => promptLine(t, today, words(t, noMoney))),
  ];
  if (open.length > CONTEXT_ITEMS) lines.push('(look todos for the rest)');
  return lines.join('\n').slice(0, CONTEXT_MAX);
}

/** What is on the screen: counts by list. */
export async function todosNote(_pathname: string, at: { date: string }): Promise<string | undefined> {
  const open = await todoRepo.open();
  const doneWeek = (await todoRepo.doneSince(addDays(at.date, -6))).length;
  if (!open.length) return `The to-do list is empty${doneWeek ? `; ${doneWeek} done this week` : ''}.`;
  const by = new Map<string, number>();
  for (const t of open) by.set(t.list ?? 'no list', (by.get(t.list ?? 'no list') ?? 0) + 1);
  const pressing = open.filter((t) => isPressing(t, at.date)).length;
  return `On screen: ${open.length} open (${[...by].sort(([a], [b]) => (a === 'no list' ? 1 : b === 'no list' ? -1 : a.localeCompare(b))).map(([k, v]) => `${k} ${v}`).join(', ')})${pressing ? `, ${pressing} due today or late` : ''}; ${doneWeek} done this week.`;
}

export const TODO_RULES = `A to-do is something he must do with no clock time: an errand, a call, a thing to buy, "someday". When he says he must or should do something and gives no time, add it with todos at once, no yes needed, in his words, on a list he would name (errands, college, a client). With a date the world expects (exam, bill, meeting) it goes in Coming up; with a time today it is a plan block. Never file one thing in two places. Tick with todosDone when he says it is done.`;

const NOTES = `plan: todos [{text, due, list, priority}] adds to-dos at once: text in his words; due a day he wants it done by (today, tomorrow or YYYY-MM-DD; 'none' clears); list one short word of his; priority 1 must, 2 normal, 3 whenever. An open one sent again gets the new due, list or priority. log: todosDone ['words'] ticks open to-dos. look todos: the list and this week's done; query 'all' for older.`;

const SPACE_RULES = `He is looking at his to-do list, so a line here is about the list unless it clearly is not. "Add X", "I need to X", a bare noun ("milk"), "X is done", "move X to college", "X by Friday": file it with todos or todosDone at once and answer in a few words. If he asks what to do next, pick one or two from the list by due day and priority and say why in one line. If a line holds several things, add each as its own to-do.`;

export const todosPart: AssistantPart = {
  id: 'todos',
  shelf: { label: 'To-do', path: '/todos' },
  fields: { plan: FIELDS_PLAN, log: FIELDS_LOG },
  run: { plan: runPlan, log: runLog },
  looks: { todos: lookTodos },
  screens: { todos: { path: '/todos', label: 'the to-do list' } },
  describe: {
    log: 'todosDone ticks to-dos.',
    look: 'todos: the to-do list.',
  },
  toolNotes: NOTES,
  rules: { title: 'To-do', body: TODO_RULES },
  context: todosContext,
  space: { path: '/todos', label: 'the to-do list', rules: SPACE_RULES, note: todosNote },
  examples: {
    async setup() {
      await todoRepo.add({ text: 'Renew bike insurance', list: 'errands' });
    },
    plan: { date: 'today', todos: [{ text: 'Buy printer ink', due: 'tomorrow', list: 'errands', priority: 1 }] },
    log: { todosDone: ['bike insurance'] },
    looks: [{ what: 'todos' }, { what: 'todos', query: 'all' }],
  },
};

