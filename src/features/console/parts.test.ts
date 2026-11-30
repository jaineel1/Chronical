import { describe, expect, it } from 'vitest';
import { PARTS, hasPartFields, partDescribe, partFields, partLook, partLookKinds, partPromptStatic, partScreens, readPartPrompt, runParts } from './parts';
import type { AssistantPart } from './partTypes';

/** The fields, look kinds and screens the tools have without any part. A part may not reuse one. */
const CORE = {
  log: ['numbers', 'routines', 'meals', 'notes', 'contacts', 'quests'],
  plan: ['date', 'blocks', 'promises'],
  remember: ['facts', 'links', 'overall', 'areas', 'picks', 'dropPicks'],
  looks: ['day', 'days', 'person', 'goal', 'routine', 'area', 'search', 'origin'],
  screens: ['console', 'morning', 'letter', 'campfire', 'map', 'you', 'people', 'now', 'web', 'progress', 'vault', 'settings', 'timetable', 'letters', 'archive', 'routines', 'goals', 'skills', 'books', 'days', 'weekly', 'monthly', 'journey', 'read', 'more'],
};

function repeats(names: string[]): string[] {
  return names.filter((n, i) => names.indexOf(n) !== i);
}

describe('the registered parts', () => {
  it('have unique ids and a shelf each', () => {
    expect(repeats(PARTS.map((p) => p.id))).toEqual([]);
    for (const p of PARTS) expect(p.shelf.label.trim(), p.id).not.toBe('');
  });

  it('never reuse a field of the tool or of another part', () => {
    for (const tool of ['log', 'plan', 'remember'] as const) {
      const added = PARTS.flatMap((p) => Object.keys(p.fields?.[tool] ?? {}));
      expect(repeats([...CORE[tool], ...added]), tool).toEqual([]);
    }
  });

  it('never reuse a look kind or a screen', () => {
    expect(repeats([...CORE.looks, ...PARTS.flatMap((p) => Object.keys(p.looks ?? {}))])).toEqual([]);
    expect(repeats([...CORE.screens, ...PARTS.flatMap((p) => Object.keys(p.screens ?? {}))])).toEqual([]);
    for (const kind of partLookKinds()) expect(kind.length, kind).toBeLessThanOrEqual(20);
  });

  it('run the fields they declare, and only declare fields they run', () => {
    for (const p of PARTS) {
      for (const tool of ['log', 'plan', 'remember'] as const) {
        const declares = Object.keys(p.fields?.[tool] ?? {}).length > 0;
        expect(`${p.id} ${tool}: ${!!p.run?.[tool]}`).toBe(`${p.id} ${tool}: ${declares}`);
      }
    }
  });

  it('keep each description clause short and each tool note free of headings', () => {
    for (const p of PARTS) {
      for (const clause of Object.values(p.describe ?? {})) expect(clause.length, `${p.id}: ${clause}`).toBeLessThanOrEqual(160);
      expect(/^#/m.test(p.toolNotes ?? ''), `${p.id}: tool notes are lines, not sections`).toBe(false);
      expect(/^#/m.test(p.rules?.body ?? ''), `${p.id}: the rules body has no heading of its own`).toBe(false);
    }
  });
});

describe('the registry helpers', () => {
  const calls: string[] = [];
  const a: AssistantPart = {
    id: 'a',
    shelf: { label: 'A', path: '/a' },
    fields: { log: { alpha: { type: 'string' } } },
    run: {
      log: async (input, run) => {
        calls.push('a');
        if (input.alpha) run.keep(`alpha ${String(input.alpha)}`);
      },
    },
    looks: { thing: async (input) => `thing ${String(input.name)}` },
    screens: { aa: { path: '/a', label: 'A' } },
    describe: { log: 'Also alpha.' },
    toolNotes: 'log: alpha is a word.',
    rules: { title: 'Alpha', body: 'Use alpha.' },
    context: async () => '## Alpha\nOne.',
  };
  const b: AssistantPart = {
    id: 'b',
    shelf: { label: 'B' },
    fields: { log: { beta: { type: 'number' } }, remember: { gamma: { type: 'string' } } },
    run: {
      log: async () => {
        calls.push('b');
        throw new Error('Beta broke.');
      },
    },
    context: async () => {
      throw new Error('no');
    },
  };
  const parts = [a, b];

  it('merges fields, descriptions, screens and look kinds', async () => {
    expect(Object.keys(partFields('log', parts))).toEqual(['alpha', 'beta']);
    expect(Object.keys(partFields('remember', parts))).toEqual(['gamma']);
    expect(partDescribe('log', parts)).toBe(' Also alpha.');
    expect(partDescribe('look', parts)).toBe('');
    expect(partScreens(parts)).toEqual({ aa: { path: '/a', label: 'A' } });
    expect(partLookKinds(parts)).toEqual(['thing']);
    expect(await partLook('thing', parts)?.({ name: 'x' }, { date: '2026-11-25' })).toBe('thing x');
    expect(partLook('nothing', parts)).toBeUndefined();
  });

  it('gives a call to every part that reads the tool, and a part that throws loses only its own work', async () => {
    calls.length = 0;
    const r = await runParts('log', { alpha: 'one' }, { date: '2026-11-25', now: new Date() }, parts);
    expect(calls).toEqual(['a', 'b']);
    expect(r.kept.map((k) => `${k.part.id}: ${k.text}`)).toEqual(['a: alpha one']);
    expect(r.problems).toEqual(['Beta broke.']);
    expect((await runParts('plan', {}, { date: '2026-11-25', now: new Date() }, parts)).kept).toEqual([]);
  });

  it('knows when a call carries a part field', () => {
    expect(hasPartFields('log', { alpha: 'x' }, parts)).toBe(true);
    expect(hasPartFields('log', { alpha: '' }, parts)).toBe(false);
    expect(hasPartFields('log', { numbers: {} }, parts)).toBe(false);
  });

  it('collects rules, tool notes and the context blocks that could be read', async () => {
    expect(partPromptStatic(parts)).toEqual({ rules: [{ title: 'Alpha', body: 'Use alpha.' }], toolNotes: ['log: alpha is a word.'] });
    expect((await readPartPrompt({ date: '2026-11-25', now: new Date() }, parts)).blocks).toEqual(['## Alpha\nOne.']);
  });
});
