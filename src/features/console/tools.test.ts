/**
 * The tools against their own documentation: every field a tool's schema offers is read by its
 * parser, and the prompt's "How the tools work" names every field and nothing the schemas lack. A field
 * added to one side only fails here.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { profileRepo, resetAll, routineRepo } from '@/data/repo';
import type { NightlyInput } from '@/lib/prompt/nightly';
import type { SampleToolInputSchema } from '@/lib/claude/host';
import { consoleInstructions } from '@/lib/prompt/console';
import { goalRepo, personRepo } from '@/features/editors/lib/repos';
import { parseChange, runDecide, runLog, runPlanWithParts, runPropose, runRemember, runShow, voiceTools, type ChangeContext } from './commands';
import { PARTS, partPromptStatic } from './parts';
import { runLook } from './look';
import { makeHost } from './testHost';
import { db } from '@/data/db';

type Json = Record<string, unknown>;

/** Every field path a schema offers: "numbers.mood", "routines[].done". */
function schemaPaths(schema: Json, prefix = ''): string[] {
  const out: string[] = [];
  const props = (schema.properties ?? {}) as Record<string, Json>;
  for (const [key, prop] of Object.entries(props)) {
    const p = prefix ? `${prefix}.${key}` : key;
    out.push(p);
    if (prop.type === 'object') out.push(...schemaPaths(prop, p));
    const items = prop.items as Json | undefined;
    if (prop.type === 'array' && items?.type === 'object') out.push(...schemaPaths(items, `${p}[]`));
  }
  return out;
}

/** Wraps an input so every field the parser reads is recorded by its path. */
function recorder() {
  const seen = new Set<string>();
  const wrap = <T,>(v: T, path = ''): T => {
    if (!v || typeof v !== 'object') return v;
    return new Proxy(v as object, {
      get(target, key, receiver) {
        const value: unknown = Reflect.get(target, key, receiver);
        if (typeof key !== 'string') return value;
        if (Array.isArray(target)) return /^\d+$/.test(key) ? wrap(value, `${path}[]`) : value;
        const p = path ? `${path}.${key}` : key;
        seen.add(p);
        return wrap(value, p);
      },
    }) as T;
  };
  return { seen, wrap };
}

function toolSchema(name: string): Json {
  const t = voiceTools(makeHost().host).find((x) => x.name === name);
  if (!t) throw new Error(`no tool ${name}`);
  return t.inputSchema as SampleToolInputSchema as Json;
}

function missing(schema: Json, seen: Set<string>, prefix = ''): string[] {
  return schemaPaths(schema, prefix).filter((p) => !seen.has(p));
}

/** One example of every change kind, each with every field the prompt names for it. */
function changeExamples(goalId: string): Json[] {
  return [
    { kind: 'add_goal', title: 'Ten clients', pillar: 'Work', why: 'Rent', targetDate: '2027-02-01', page: 'Pipeline', tracker: 'Clients' },
    { kind: 'update_goal', id: goalId, newTitle: 'A marathon', why: 'Health', targetDate: 'none', pillar: 'Body', page: 'Marathon plan', tracker: 'none' },
    { kind: 'close_goal', title: 'Run a marathon', status: 'done' },
    { kind: 'add_milestone', goal: 'Run a marathon', goalId, title: 'Half', dueDate: '2026-12-20' },
    { kind: 'add_milestone', goal: 'Run a marathon', title: 'Build', from: '2027-01-01', dueDate: '2027-01-28', focus: 'Four runs a week' },
    { kind: 'update_milestone', goal: 'Run a marathon', title: 'Base', newTitle: 'Base miles', from: '2026-12-01', dueDate: '2026-12-21', focus: 'Easy only', done: true },
    { kind: 'remove_milestone', goal: 'Run a marathon', title: 'Base' },
    { kind: 'add_routine', name: 'Swim', pillar: 'Body', subStat: 'Endurance', weight: 2, days: [1, 3], window: '06:30-07:00', upside: 'Fit', cost: 'Time', goal: 'Run a marathon' },
    { kind: 'update_routine', name: 'Gym', newName: 'Lift', pillar: 'Body', subStat: 'Strength', weight: 4, days: ['mon'], window: 'none', upside: 'Strong', cost: 'Sore', goal: goalId },
    { kind: 'archive_routine', id: 'nope', name: 'Gym' },
    { kind: 'set_targets', targets: { kcal: 2200, proteinG: 140, waterL: 3, steps: 9000, sleepHours: 8, screenMin: 120 } },
    { kind: 'set_timetable', days: [1], entries: [{ day: 1, start: '9:00', end: '10:00', title: 'OS', kind: 'lab', room: 'A1', teacher: 'Rao', code: 'CS301' }] },
    { kind: 'set_state_of_me', md: 'Who I am now.' },
    { kind: 'fresh_start' },
    { kind: 'add_person', name: 'Ishaan', circle: 'client', closeness: 3, contactEveryDays: 14, wantCloser: true },
    { kind: 'rate_skill', name: 'Running', level: 40, why: '5 km in 27 min', pillar: 'Body' },
    { kind: 'set_substat', pillar: 'Body', subStat: 'Strength', level: 12 },
  ];
}

/** The "How the tools work" section of the prompt. */
function toolsText(): string {
  const md = consoleInstructions({ displayName: 'Jai' } as NightlyInput, { canAct: true, parts: { ...partPromptStatic(), blocks: [] } });
  const from = md.indexOf('## How the tools work');
  const to = md.indexOf('\n## ', from + 5);
  return md.slice(from, to < 0 ? undefined : to);
}

/** What the parts add to one tool's example input: between them, every field they add to that tool. */
function partExample(tool: 'log' | 'plan' | 'remember'): Json {
  return Object.assign({}, ...PARTS.map((p) => p.examples?.[tool] ?? {})) as Json;
}

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
  for (const p of PARTS) await p.examples?.setup?.();
});

describe('every schema field is read by its parser', () => {
  it('log', async () => {
    await routineRepo.create({ name: 'Gym', pillar: 'BODY', subStat: 'Strength', weight: 3, days: [], upside: '', cost: '', streak: 0, shields: 1, archived: false, sortOrder: 0 });
    await personRepo.create({ name: 'Asha', circle: 'close', closeness: 4, contactEveryDays: 7, wantCloser: false });
    const r = recorder();
    const numbers = Object.fromEntries(schemaPaths(toolSchema('log')).filter((p) => p.startsWith('numbers.')).map((p) => [p.slice(8), 1]));
    await runLog(makeHost().host, r.wrap({
      numbers: { ...numbers, weightKg: 70, mood: 3, stress: 2, workoutType: 'Run', feltLine: 'Fine', topWin: 'Shipped', gratitude: 'Rain', phoneFreeEvening: true },
      routines: [{ name: 'Gym', done: true }],
      meals: [{ name: 'Dal', slot: 'lunch', count: 1, grams: 200, kcal: 300, proteinG: 12, carbsG: 40, fatG: 8 }],
      notes: ['A note'],
      contacts: [{ name: 'Asha', kind: 'call', note: 'Talked' }],
      quests: [{ text: 'Something', done: true }],
      blocks: [{ text: 'Deep work', done: true }],
      ...partExample('log'),
    }));
    expect(missing(toolSchema('log'), r.seen)).toEqual([]);
  });

  it('plan', async () => {
    const r = recorder();
    await runPlanWithParts(makeHost().host, r.wrap({ date: 'tomorrow', blocks: [{ start: '09:00', end: '10:00', text: 'Work', pillar: 'Work' }], promises: [{ text: 'Call home', pillar: 'Mind' }], ...partExample('plan') }));
    expect(missing(toolSchema('plan'), r.seen)).toEqual([]);
  });

  it('propose: every kind, together', async () => {
    await routineRepo.create({ name: 'Gym', pillar: 'BODY', subStat: 'Strength', weight: 3, days: [], upside: '', cost: '', streak: 0, shields: 1, archived: false, sortOrder: 0 });
    const goal = await goalRepo.save({ title: 'Run a marathon', pillar: 'BODY', why: '', status: 'active' }, [{ title: 'Base', from: '2026-12-01', dueDate: '2026-12-14' }], []);
    const ctx: ChangeContext = { routines: await routineRepo.listActive(), skills: [], goals: await db.goals.toArray(), milestones: await db.milestones.toArray(), newGoals: ['Ten clients'] };
    const r = recorder();
    for (const ex of changeExamples(goal.id)) {
      const c = parseChange(r.wrap(ex, 'changes[]'), ctx);
      expect(typeof c === 'string' ? `${String(ex.kind)}: ${c}` : 'ok').toBe('ok');
      // An example offers nothing the schema lacks.
      const offered = schemaPaths(toolSchema('propose'));
      for (const key of Object.keys(ex)) expect(offered).toContain(`changes[].${key}`);
    }
    r.seen.add('changes'); // runPropose reads the list itself
    expect(missing(toolSchema('propose'), r.seen)).toEqual([]);
  });

  it('decide', async () => {
    const h = makeHost({ turn: 1 });
    await runPropose(h.host, { changes: ['A', 'B', 'C'].map((t) => ({ kind: 'add_goal', title: t, pillar: 'Work' })) });
    h.host.turn = 2;
    const r = recorder();
    await runDecide(h.host, r.wrap({ apply: [1], drop: [2], yes: true, items: [3] }));
    expect(missing(toolSchema('decide'), r.seen)).toEqual([]);
  });

  it('look', async () => {
    await goalRepo.save({ title: 'Run a marathon', pillar: 'BODY', why: '', status: 'active' }, [], []);
    const r = recorder();
    const host = makeHost().host;
    await runLook(host, r.wrap({ what: 'day', date: 'today' }));
    await runLook(host, r.wrap({ what: 'days', from: '2026-11-20', to: '2026-11-25' }));
    await runLook(host, r.wrap({ what: 'goal', name: 'Run a marathon' }));
    await runLook(host, r.wrap({ what: 'search', query: 'marathon' })).catch(() => '');
    // Every kind a part adds answers its own example.
    for (const p of PARTS) for (const ex of p.examples?.looks ?? []) expect(typeof (await runLook(host, r.wrap(ex)))).toBe('string');
    expect(missing(toolSchema('look'), r.seen)).toEqual([]);
  });

  it('remember and show', async () => {
    const r = recorder();
    await runRemember(makeHost().host, r.wrap({ facts: [{ type: 'person', label: 'Asha', fact: 'Asha is a friend.' }], links: [{ from: 'Asha', to: 'Gym', relation: 'trains at', note: 'Mornings' }],
      overall: 'Steady.',
      areas: [{ area: 'body', state: '82 kg', next: 'Squat' }],
      picks: [{ kind: 'book', title: 'Deep Work', by: 'Cal Newport', why: 'Focus', area: 'work' }],
      dropPicks: ['Nothing'],
      ...partExample('remember'),
    }));
    expect(missing(toolSchema('remember'), r.seen)).toEqual([]);
    const s = recorder();
    runShow(makeHost().host, s.wrap({ screen: 'map', pillar: 'Body' }));
    expect(missing(toolSchema('show'), s.seen)).toEqual([]);
  });
});

describe('the prompt names what the schemas offer, and only that', () => {
  const tools = voiceTools(makeHost().host);
  const leaf = (p: string) => p.replace(/\[\]/g, '').split('.').pop()!;

  it('every field of log, plan, propose, decide and look is named in "How the tools work"', () => {
    const text = toolsText();
    const unnamed: string[] = [];
    for (const t of tools.filter((x) => ['log', 'plan', 'propose', 'decide', 'look'].includes(x.name))) {
      for (const p of schemaPaths(t.inputSchema as Json)) {
        if (!new RegExp(`\\b${leaf(p)}\\b`).test(text)) unnamed.push(`${t.name}: ${p}`);
      }
    }
    expect(unnamed).toEqual([]);
  });

  it('every field-like name in "How the tools work" is a field of some schema', () => {
    const offered = new Set(tools.flatMap((t) => schemaPaths(t.inputSchema as Json).map(leaf)));
    const camel = [...new Set(toolsText().match(/\b[a-z]+(?:[A-Z][a-z0-9]*)+\b/g) ?? [])];
    expect(camel.filter((w) => !offered.has(w))).toEqual([]);
  });

  it('every field a part adds is named in "How the tools work", whichever tool it is on', () => {
    const text = toolsText();
    const unnamed: string[] = [];
    for (const p of PARTS) {
      for (const tool of ['log', 'plan', 'remember'] as const) {
        for (const path of schemaPaths({ properties: p.fields?.[tool] ?? {} })) {
          if (!new RegExp(`\\b${leaf(path)}\\b`).test(text)) unnamed.push(`${p.id} ${tool}: ${path}`);
        }
      }
      for (const kind of Object.keys(p.looks ?? {})) if (!new RegExp(`\\b${kind}\\b`).test(text)) unnamed.push(`${p.id} look: ${kind}`);
    }
    expect(unnamed).toEqual([]);
  });

  it('every change kind is documented', () => {
    const text = toolsText();
    const kinds = ((toolSchema('propose').properties as Json).changes as Json).items as Json;
    const list = ((kinds.properties as Json).kind as Json).enum as string[];
    for (const k of list) expect(text).toContain(`- ${k}:`);
  });
});
