import { describe, expect, it } from 'vitest';
import { MAX_STARTERS, isRunningStage, starters } from './starters';

const quiet = { jots: 0, late: 0, hour: 15, rollover: 4 };

describe('starters', () => {
  it('always offers "What do I do now", last', () => {
    expect(starters(quiet)).toEqual(['What do I do now']);
  });

  it('plans before noon and closes after 18:00, the small hours counting as evening', () => {
    expect(starters({ ...quiet, hour: 8 })).toEqual(['Plan my day', 'What do I do now']);
    expect(starters({ ...quiet, hour: 19 })).toEqual(['Close my day', 'What do I do now']);
    expect(starters({ ...quiet, hour: 1 })).toEqual(['Close my day', 'What do I do now']);
    expect(starters({ ...quiet, hour: 12 })).toEqual(['What do I do now']);
  });

  it('builds each line from what is true, most pressing first', () => {
    expect(starters({ jots: 2, late: 1, dueDeck: 'OS', program: 'Invoicing module', hour: 15, rollover: 4 })).toEqual([
      'File what I jotted',
      'What am I late on',
      'Quiz me on OS',
      'How is Invoicing module going',
      'What do I do now',
    ]);
  });

  it('keeps at most five and shortens long names', () => {
    const lines = starters({ jots: 1, late: 3, dueDeck: 'Operating systems mid-semester revision deck', program: 'P', hour: 9, rollover: 4 });
    expect(lines).toHaveLength(MAX_STARTERS);
    expect(lines.at(-1)).toBe('What do I do now');
    expect(lines).not.toContain('Plan my day');
    expect(lines[2]!.length).toBeLessThanOrEqual('Quiz me on '.length + 32);
    expect(lines[2]).toMatch(/\.\.\.$/);
  });
});

describe('isRunningStage', () => {
  const today = '2026-11-26';
  it('is a stage from on or before today to on or after today, not done', () => {
    expect(isRunningStage({ from: '2026-11-20', dueDate: '2026-11-30' }, today)).toBe(true);
    expect(isRunningStage({ from: today, dueDate: today }, today)).toBe(true);
    expect(isRunningStage({ from: '2026-11-20', dueDate: '2026-11-30', doneAt: '2026-11-25T10:00:00Z' }, today)).toBe(false);
    expect(isRunningStage({ from: '2026-11-27', dueDate: '2026-11-30' }, today)).toBe(false);
    expect(isRunningStage({ from: '2026-11-01', dueDate: '2026-11-25' }, today)).toBe(false);
    expect(isRunningStage({ dueDate: '2026-11-30' }, today)).toBe(false);
  });
});
