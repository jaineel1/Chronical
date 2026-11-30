import { describe, expect, it } from 'vitest';
import type { Milestone } from '@/data/types';
import { newStageRow, stageDrafts, stageErrors, stageRows, type StageRow } from './stageForm';
import { currentStage, stateText } from './stages';

const base = { goalId: 'g', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' };
const ms = (over: Partial<Milestone> & { id: string; title: string }): Milestone => ({ ...base, ...over });
const row = (over: Partial<StageRow> & { key: string }): StageRow => ({ title: 'A', from: '2026-12-01', dueDate: '2026-12-10', focus: '', done: false, ...over });

describe('stage rows', () => {
  it('takes only stages, in the order they run', () => {
    const rows = stageRows([
      ms({ id: 'b', title: 'Two', from: '2026-12-11', dueDate: '2026-12-20' }),
      ms({ id: 'x', title: 'Plain', dueDate: '2026-12-31' }),
      ms({ id: 'a', title: 'One', from: '2026-12-01', dueDate: '2026-12-10', doneAt: '2026-12-10T00:00:00.000Z', focus: 'F' }),
    ]);
    expect(rows.map((r) => [r.id, r.done, r.focus])).toEqual([
      ['a', true, 'F'],
      ['b', false, ''],
    ]);
  });

  it('a new stage starts the day after the last ends, or today, and runs four weeks', () => {
    expect(newStageRow([row({ key: '1', dueDate: '2026-12-10' })], '2026-11-25')).toMatchObject({ from: '2026-12-11', dueDate: '2027-01-07' });
    expect(newStageRow([row({ key: '1', dueDate: '2026-11-01' })], '2026-11-25')).toMatchObject({ from: '2026-11-25' });
    expect(newStageRow([], '2026-11-25')).toMatchObject({ from: '2026-11-25', dueDate: '2026-12-22' });
  });

  it('checks titles, dates and overlaps', () => {
    const e = stageErrors([
      row({ key: '1' }),
      row({ key: '2', title: '', from: '2027-02-01', dueDate: '2027-02-10' }),
      row({ key: '3', from: '2026-12-20', dueDate: '2026-12-19' }),
      row({ key: '4', from: '2026-12-05', dueDate: '2026-12-15', title: 'Clash' }),
      row({ key: '5', from: '', title: 'No start' }),
    ]);
    expect(e['1']).toBe('It overlaps stage 4, Clash. Move one of them.');
    expect(e['2']).toBe('Give stage 2 a title.');
    expect(e['3']).toBe('The end comes before the start.');
    expect(e['5']).toBe('A stage needs a start and an end.');
    expect(stageErrors([row({ key: '1' }), row({ key: '2', from: '2026-12-11', dueDate: '2026-12-20' })])).toEqual({});
  });

  it('drafts keep the done time, stamp a new tick, and clear a reopened one', () => {
    const d = stageDrafts(
      [row({ key: '1', id: 'a', done: true, doneAt: 'then' }), row({ key: '2', done: true }), row({ key: '3', id: 'c', doneAt: 'then' })],
      () => 'now',
    );
    expect(d.map((x) => x.doneAt)).toEqual(['then', 'now', undefined]);
    expect(d[0]).toEqual({ id: 'a', title: 'A', from: '2026-12-01', dueDate: '2026-12-10', focus: undefined, doneAt: 'then' });
  });
});

describe('stage state', () => {
  it('reads done, running, coming and ended', () => {
    const s = { from: '2026-11-17', dueDate: '2026-12-14' };
    expect(stateText(s, '2026-11-25')).toBe('running, day 9 of 28');
    expect(stateText(s, '2026-11-10')).toBe('starts 17 Nov, in 7 days');
    expect(stateText(s, '2026-12-16')).toBe('ended 2 days ago, not closed');
    expect(stateText({ ...s, doneAt: 'x' }, '2026-12-16')).toBe('done');
  });

  it('the current stage: running, else ended and open, else next', () => {
    const stages = [
      ms({ id: 'a', title: 'One', from: '2026-11-01', dueDate: '2026-11-10', doneAt: 'x' }),
      ms({ id: 'b', title: 'Two', from: '2026-11-11', dueDate: '2026-11-20' }),
      ms({ id: 'c', title: 'Three', from: '2026-11-21', dueDate: '2026-11-30' }),
    ];
    expect(currentStage(stages, '2026-11-25')).toMatchObject({ n: 3, of: 3, state: 'running' });
    expect(currentStage(stages.slice(0, 2), '2026-11-25')).toMatchObject({ n: 2, state: 'ended' });
    expect(currentStage([stages[0]!], '2026-11-25')).toBeUndefined();
  });
});

describe('the map row label', () => {
  it('says the stage, all done, or nothing', async () => {
    const { programStageLabel } = await import('./stages');
    const a = ms({ id: 'a', title: 'One', from: '2026-11-01', dueDate: '2026-11-10', doneAt: 'x' });
    const b = ms({ id: 'b', title: 'Two', from: '2026-11-11', dueDate: '2026-11-30' });
    expect(programStageLabel([a, b, ms({ id: 'p', title: 'Plain' })], '2026-11-25')).toBe('Stage 2 of 2');
    expect(programStageLabel([a], '2026-11-25')).toBe('All 1 stage done');
    expect(programStageLabel([ms({ id: 'p', title: 'Plain' })], '2026-11-25')).toBeUndefined();
  });
});
