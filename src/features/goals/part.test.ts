import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/data/db';
import { goalNoteRepo } from '@/data/goalNoteRepo';
import { profileRepo, resetAll, stamp } from '@/data/repo';
import type { Goal, GoalStatus, Milestone } from '@/data/types';
import type { PartRun } from '@/features/console/partTypes';
import type { Raw } from '@/features/console/raw';
import { goalIdOf, goalsPart } from './part';

const TODAY = '2026-11-25';

function runner() {
  const kept: string[] = [];
  const problems: string[] = [];
  const run: PartRun = { date: TODAY, now: new Date(`${TODAY}T12:00:00`), keep: (t) => kept.push(t), problem: (t) => problems.push(t) };
  return { kept, problems, run };
}

async function plan(input: Raw) {
  const r = runner();
  await goalsPart.run!.plan!(input, r.run);
  return r;
}

async function goal(title: string, status: GoalStatus = 'active', extra: Partial<Goal> = {}): Promise<Goal> {
  const g = stamp<Goal>({ pillar: 'BODY', title, why: 'Because.', status, ...extra });
  await db.goals.put(g);
  return g;
}

const look = (input: Raw) => goalsPart.looks!.goalnotes!(input, { date: TODAY });

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('size budgets', () => {
  it('stays inside the limits', () => {
    expect(JSON.stringify(goalsPart.fields).length).toBeLessThan(450);
    expect(goalsPart.rules!.body.length).toBeLessThanOrEqual(600);
    expect(goalsPart.toolNotes!.length).toBeLessThanOrEqual(500);
    expect(goalsPart.space!.rules.length).toBeLessThanOrEqual(900);
  });
});

describe('plan goalLines', () => {
  it('adds do, dont and advice with who said them', async () => {
    const g = await goal('Sub-4 marathon');
    const r = await plan({ goalLines: [{ goal: 'marathon', do: ['Long run on Sunday'], dont: ['No two hard days in a row'], advice: ['Move the tempo run to Wednesday'] }] });
    expect(r.problems).toEqual([]);
    expect(r.kept).toEqual([
      'Sub-4 marathon, do: Long run on Sunday',
      'Sub-4 marathon, do not: No two hard days in a row',
      'Sub-4 marathon, advice: Move the tempo run to Wednesday',
    ]);
    const rows = await goalNoteRepo.list(g.id);
    expect(rows.map((n) => `${n.kind}/${n.from}/${n.date}`)).toEqual(['do/you/2026-11-25', 'dont/you/2026-11-25', 'advice/claude/2026-11-25']);
  });

  it('caps lines at five per list and 200 characters', async () => {
    const g = await goal('Sub-4 marathon');
    await plan({ goalLines: [{ goal: 'marathon', do: ['a', 'b', 'c', 'd', 'e', 'f', 'g'], dont: ['x'.repeat(500)] }] });
    const rows = await goalNoteRepo.list(g.id);
    expect(rows.filter((n) => n.kind === 'do')).toHaveLength(5);
    expect(rows.find((n) => n.kind === 'dont')!.text).toHaveLength(200);
  });

  it('says so for an unknown goal and for a missing one', async () => {
    await goal('Sub-4 marathon');
    const r = await plan({ goalLines: [{ goal: 'learn piano', do: ['Scales'] }, { do: ['x'] }] });
    expect(r.kept).toEqual([]);
    expect(r.problems[0]).toMatch(/No goal is called "learn piano"/);
    expect(r.problems[1]).toMatch(/without the goal/);
    expect(await goalNoteRepo.list()).toHaveLength(0);
  });

  it('asks instead of guessing between two equal goals', async () => {
    await goal('Run a marathon');
    await goal('Cycle a marathon');
    const r = await plan({ goalLines: [{ goal: 'marathon', do: ['Sleep 8 hours'] }] });
    expect(r.kept).toEqual([]);
    expect(r.problems[0]).toMatch(/could be "Cycle a marathon" or "Run a marathon"/);
    expect(await goalNoteRepo.list()).toHaveLength(0);
  });

  it('finds an active goal before a paused one, and a paused one when it is the only match', async () => {
    const paused = await goal('Learn piano', 'paused');
    const active = await goal('Learn piano chords', 'active');
    await plan({ goalLines: [{ goal: 'piano', do: ['Ten minutes a day'] }] });
    expect(await goalNoteRepo.list(active.id)).toHaveLength(1);
    expect(await goalNoteRepo.list(paused.id)).toHaveLength(0);
    await plan({ goalLines: [{ goal: 'Learn piano', do: ['x'] }] });
    expect((await goalNoteRepo.list(paused.id)).length + (await goalNoteRepo.list(active.id)).length).toBe(2);
  });

  it('a line said twice is one line, with a plain problem the second time', async () => {
    const g = await goal('Sub-4 marathon');
    await plan({ goalLines: [{ goal: 'marathon', do: ['Long run on Sunday'] }] });
    const r = await plan({ goalLines: [{ goal: 'marathon', do: ['long run on sunday.'] }] });
    expect(r.kept).toEqual([]);
    expect(r.problems[0]).toMatch(/already on Sub-4 marathon/);
    expect(await goalNoteRepo.list(g.id)).toHaveLength(1);
  });

  it('closes lines by their words: close drops any kind, taken marks advice done', async () => {
    const g = await goal('Sub-4 marathon');
    await goalNoteRepo.add({ goalId: g.id, kind: 'dont', text: 'No two hard days in a row', from: 'you', date: TODAY });
    await goalNoteRepo.add({ goalId: g.id, kind: 'advice', text: 'Move the tempo run to Wednesday', from: 'claude', date: TODAY });
    await goalNoteRepo.add({ goalId: g.id, kind: 'advice', text: 'Book a half marathon as a test', from: 'claude', date: TODAY });
    const r = await plan({ goalLines: [{ goal: 'marathon', close: ['hard days'], taken: ['tempo run', 'nothing like this'] }] });
    expect(r.kept).toEqual(['Sub-4 marathon, closed: No two hard days in a row', 'Sub-4 marathon, did: Move the tempo run to Wednesday']);
    expect(r.problems).toEqual(['No open recommendation on Sub-4 marathon matches "nothing like this".']);
    const rows = await goalNoteRepo.list(g.id);
    expect(Object.fromEntries(rows.map((n) => [n.text, n.outcome]))).toEqual({ 'No two hard days in a row': 'dropped', 'Move the tempo run to Wednesday': 'done', 'Book a half marathon as a test': undefined });
  });

  it('does not close on a tie, and taken only reads recommendations', async () => {
    const g = await goal('Sub-4 marathon');
    await goalNoteRepo.add({ goalId: g.id, kind: 'advice', text: 'Run easy on Monday', from: 'claude', date: TODAY });
    await goalNoteRepo.add({ goalId: g.id, kind: 'advice', text: 'Run easy on Friday', from: 'claude', date: TODAY });
    await goalNoteRepo.add({ goalId: g.id, kind: 'do', text: 'Sleep by 23:00', from: 'you', date: TODAY });
    const r = await plan({ goalLines: [{ goal: 'marathon', taken: ['run easy'] }, { goal: 'marathon', taken: ['sleep'] }] });
    expect(r.kept).toEqual([]);
    expect(r.problems[0]).toMatch(/could be "Run easy on Friday" or "Run easy on Monday"/);
    expect(r.problems[1]).toMatch(/No open recommendation/);
  });

  it('never suggests again what he did or turned down, but lets him take a rule up again', async () => {
    const g = await goal('Sub-4 marathon');
    await goalNoteRepo.add({ goalId: g.id, kind: 'advice', text: 'Buy a watch', from: 'claude', date: TODAY });
    await goalNoteRepo.add({ goalId: g.id, kind: 'do', text: 'Stretch daily', from: 'you', date: TODAY });
    await plan({ goalLines: [{ goal: 'marathon', close: ['watch', 'stretch'] }] });
    const r = await plan({ goalLines: [{ goal: 'marathon', advice: ['Buy a watch'], do: ['Stretch daily'] }] });
    expect(r.problems[0]).toMatch(/turned down/);
    expect(r.kept).toEqual(['Sub-4 marathon, do: Stretch daily']);
    expect((await goalNoteRepo.open(g.id)).map((n) => n.text)).toEqual(['Stretch daily']);
  });

  it('does nothing without the field, and says when it cannot be read', async () => {
    await goal('Sub-4 marathon');
    expect((await plan({ date: 'today' })).problems).toEqual([]);
    expect((await plan({ goalLines: 'yes' })).problems).toHaveLength(1);
  });

  it('reads only six goals a call', async () => {
    await goal('Sub-4 marathon');
    const r = await plan({ goalLines: Array.from({ length: 7 }, () => ({ goal: 'marathon', do: [] })) });
    expect(r.problems).toEqual(['Only the first 6 goals were read; send the rest in another call.']);
  });
});

describe('look goalnotes', () => {
  it('gives one goal its open lines and its last closed recommendations', async () => {
    const g = await goal('Sub-4 marathon');
    await goalNoteRepo.add({ goalId: g.id, kind: 'do', text: 'Long run on Sunday', from: 'you', date: TODAY });
    const a = await goalNoteRepo.add({ goalId: g.id, kind: 'advice', text: 'Book the half', from: 'claude', date: TODAY });
    await goalNoteRepo.close(a.note.id, 'done');
    const text = await look({ name: 'marathon' });
    expect(text).toContain('Do:\n- Long run on Sunday (his)');
    expect(text).toContain('Do not: none');
    expect(text).toContain('Earlier recommendations:\n- Book the half (he did it)');
  });

  it('gives every active goal one line with no name, and an error for an unknown or ambiguous one', async () => {
    const g = await goal('Sub-4 marathon');
    await goal('Squat 80 kg');
    await goal('Old thing', 'paused');
    await goalNoteRepo.add({ goalId: g.id, kind: 'advice', text: 'Book the half', from: 'claude', date: TODAY });
    const text = await look({});
    expect(text.split('\n').sort()).toEqual(['- Squat 80 kg: 0 do, 0 do not, 0 open advice', '- Sub-4 marathon: 0 do, 0 do not, 1 open advice; newest: "Book the half"']);
    await expect(look({ name: 'piano' })).rejects.toThrow(/No goal is called/);
    await goal('Sub-4 cycling marathon');
    await expect(look({ name: 'marathon' })).rejects.toThrow(/could be/);
  });
});

describe('context', () => {
  it('is undefined with no active goal or no lines', async () => {
    expect(await goalsPart.context!({ date: TODAY, now: new Date() })).toBeUndefined();
    const g = await goal('Sub-4 marathon');
    expect(await goalsPart.context!({ date: TODAY, now: new Date() })).toBeUndefined();
    const n = await goalNoteRepo.add({ goalId: g.id, kind: 'do', text: 'x', date: TODAY });
    await goalNoteRepo.close(n.note.id, 'dropped');
    expect(await goalsPart.context!({ date: TODAY, now: new Date() })).toBeUndefined();
  });

  it('counts do and do-not and names the newest open advice, for goals that have lines only', async () => {
    const g = await goal('Sub-4 marathon');
    await goal('Squat 80 kg');
    await goal('Paused', 'paused').then((p) => goalNoteRepo.add({ goalId: p.id, kind: 'do', text: 'z', date: TODAY }));
    await goalNoteRepo.add({ goalId: g.id, kind: 'do', text: 'Long run', date: TODAY });
    await goalNoteRepo.add({ goalId: g.id, kind: 'dont', text: 'No new shoes', date: TODAY });
    await goalNoteRepo.add({ goalId: g.id, kind: 'dont', text: 'No double days', date: TODAY });
    await goalNoteRepo.add({ goalId: g.id, kind: 'advice', text: 'Tempo on Wednesday', from: 'claude', date: TODAY });
    const text = await goalsPart.context!({ date: TODAY, now: new Date() });
    expect(text).toBe('## Goals: what is settled\n- Sub-4 marathon: 1 do, 2 do not; newest advice: "Tempo on Wednesday"');
  });

  it('stays under 900 characters with many goals', async () => {
    for (let i = 0; i < 8; i++) {
      const g = await goal(`Goal number ${i} with a long enough title to take room`);
      await goalNoteRepo.add({ goalId: g.id, kind: 'advice', text: 'a'.repeat(190), from: 'claude', date: TODAY });
    }
    const text = (await goalsPart.context!({ date: TODAY, now: new Date() }))!;
    expect(text.length).toBeLessThanOrEqual(900);
    expect(text.split('\n').length).toBeLessThanOrEqual(7);
  });
});

describe('space', () => {
  it('knows its path and the goal id in a path', () => {
    expect(goalsPart.space).toMatchObject({ path: '/goals', label: 'the Goals screen', pace: 'steady' });
    expect(goalIdOf('/goals/abc')).toBe('abc');
    expect(goalIdOf('/goals/abc/')).toBe('abc');
    expect(goalIdOf('/goals')).toBeUndefined();
  });

  it('note: the goal on screen in a few lines, or the active goal titles', async () => {
    const g = await goal('Sub-4 marathon', 'active', { targetDate: '2026-12-25' });
    await goal('Squat 80 kg');
    await db.milestones.put(stamp<Milestone>({ goalId: g.id, title: 'Half under 1:55' }));
    await db.milestones.put(stamp<Milestone>({ goalId: g.id, title: 'Long run 30 km', doneAt: '2026-11-01T10:00:00.000Z' }));
    await goalNoteRepo.add({ goalId: g.id, kind: 'do', text: 'Long run on Sunday', from: 'you', date: TODAY });
    await goalNoteRepo.add({ goalId: g.id, kind: 'advice', text: 'Tempo on Wednesday', from: 'claude', date: TODAY });
    const at = { date: TODAY, now: new Date() };
    const note = (await goalsPart.space!.note!(`/goals/${g.id}`, at))!;
    expect(note).toContain('On screen: the goal "Sub-4 marathon"');
    expect(note).toContain('30 days left');
    expect(note).toContain('Milestones: 1 of 2 done; next: Half under 1:55.');
    expect(note).toContain('Do: Long run on Sunday');
    expect(note).toContain('Open advice: Tempo on Wednesday');
    expect(note.split('\n').length).toBeLessThanOrEqual(10);
    for (const path of ['/goals', '/goals/missing']) {
      const titles = (await goalsPart.space!.note!(path, at))!;
      expect(titles).toMatch(/^Active goals: .*Sub-4 marathon.*\.$/);
      expect(titles).toContain('Squat 80 kg');
    }
  });
});
