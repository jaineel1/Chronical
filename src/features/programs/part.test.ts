/** The programs part: its context block (running, ended and not closed, between stages, none; tracker and page) and rules. */
import { beforeEach, describe, expect, it } from 'vitest';
import { pageRepo } from '@/data/pageRepo';
import { profileRepo, resetAll } from '@/data/repo';
import { trackerRepo } from '@/data/trackerRepo';
import { goalRepo, type MilestoneDraft } from '@/features/editors/lib/repos';
import { CONTEXT_CHARS, programsPart } from './part';

const TODAY = '2026-11-25';
const at = { date: TODAY, now: new Date(2026, 10, 25, 13, 0) };
const ctx = () => programsPart.context!(at);

async function program(title: string, stages: MilestoneDraft[], extra: { page?: string; tracker?: string } = {}) {
  return goalRepo.save({ title, pillar: 'BODY', why: '', status: 'active', ...extra }, stages, []);
}

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('context', () => {
  it('is undefined with no goal, and with goals that have no stages', async () => {
    expect(await ctx()).toBeUndefined();
    await program('Read more', [{ title: 'Ten books', dueDate: '2026-12-31' }]);
    expect(await ctx()).toBeUndefined();
  });

  it('a running stage: its place, focus, day x of y, end, and the next stage', async () => {
    await program('Cut to 68 kg', [
      { title: 'Set the deficit', from: '2026-11-01', dueDate: '2026-11-16', focus: '1,900 kcal', doneAt: '2026-11-16T10:00:00.000Z' },
      { title: 'Hold the deficit', from: '2026-11-17', dueDate: '2026-12-14', focus: 'Same kcal, 10k steps' },
      { title: 'Last push', from: '2026-12-15', dueDate: '2027-01-11' },
    ]);
    expect(await ctx()).toBe(
      '## Programs\n- Cut to 68 kg: stage 2 of 3, Hold the deficit: Same kcal, 10k steps, day 9 of 28, ends Mon 14 Dec; next stage 3, Last push, starts Tue 15 Dec (in 20 days).',
    );
  });

  it('a stage past its end and not closed', async () => {
    await program('Cut', [
      { title: 'One', from: '2026-11-01', dueDate: '2026-11-23' },
      { title: 'Two', from: '2026-11-24', dueDate: '2026-12-20' },
    ]);
    const text = (await ctx())!;
    expect(text).toContain('stage 1 ended 2 days ago and is not closed');
    expect(text).toContain('stage 2 of 2, Two, day 2 of 27');
  });

  it('between stages, and all done', async () => {
    await program('Exam prep', [
      { title: 'Syllabus', from: '2026-11-01', dueDate: '2026-11-20', doneAt: '2026-11-20T10:00:00.000Z' },
      { title: 'Mocks', from: '2026-12-01', dueDate: '2026-12-20' },
    ]);
    await program('Old cut', [{ title: 'Only', from: '2026-10-01', dueDate: '2026-10-20', doneAt: '2026-10-20T10:00:00.000Z' }]);
    const text = (await ctx())!;
    expect(text).toContain('- Exam prep: between stages; next stage 2, Mocks, starts Tue 1 Dec (in 6 days).');
    expect(text).toContain('- Old cut: all 1 stage done.');
  });

  it('names the tracker with its last reading and pace, and the page, only when they resolve', async () => {
    const { tracker } = await trackerRepo.ensure({ name: 'Mock score', unit: '%', better: 'up', target: 80, targetDate: '2026-12-20' });
    await trackerRepo.addEntry(tracker.id, { date: '2026-11-24', value: 62 });
    await pageRepo.save({ title: 'Exam method', body: 'Active recall.', by: 'claude' });
    await program('Exam prep', [{ title: 'Mocks', from: '2026-11-20', dueDate: '2026-12-20' }], { tracker: 'mock score', page: 'Exam method' });
    await program('Cut', [{ title: 'Hold', from: '2026-11-20', dueDate: '2026-12-20' }], { tracker: 'Body fat', page: 'No such page' });
    const text = (await ctx())!;
    expect(text).toMatch(/Exam prep: .*measured by Mock score: 62% yesterday, needs .* a week to 80%; method in the page Exam method\./);
    const cut = text.split('\n').find((l) => l.startsWith('- Cut'))!;
    expect(cut).not.toContain('measured by');
    expect(cut).not.toContain('method in the page');
  });

  it('a day-log series resolves as a tracker; money is left out when asked', async () => {
    await program('Cut', [{ title: 'Hold', from: '2026-11-20', dueDate: '2026-12-20' }], { tracker: 'Weight' });
    expect(await ctx()).toContain('measured by Weight: no readings yet');
    const { tracker } = await trackerRepo.ensure({ name: 'Agency income', unit: 'INR', area: 'money' });
    await trackerRepo.addEntry(tracker.id, { date: TODAY, value: 30000 });
    await program('Ten clients', [{ title: 'Pipeline', from: '2026-11-20', dueDate: '2026-12-20' }], { tracker: 'Agency income' });
    expect(await ctx()).toContain('measured by Agency income: 30,000 INR today');
    await profileRepo.updateSettingsWith(() => ({ excludeMoney: true }));
    expect(await ctx()).not.toContain('Agency income');
  });

  it('shows at most three programs and stays under the cap', async () => {
    const long = 'x'.repeat(140);
    for (const n of [1, 2, 3, 4, 5]) await program(`Program ${n} with a long enough title for this`, [{ title: `Stage ${long.slice(0, 60)}`, from: '2026-11-20', dueDate: '2026-12-20', focus: long }]);
    const text = (await ctx())!;
    expect(text.length).toBeLessThanOrEqual(CONTEXT_CHARS);
    expect(text.split('\n').filter((l) => l.startsWith('- Program')).length).toBeLessThanOrEqual(3);
    expect(text).toMatch(/and \d more: look goal for each/);
  });
});

describe('rules', () => {
  it('are titled Programs and carry the standing rules', () => {
    expect(programsPart.rules?.title).toBe('Programs');
    const body = programsPart.rules!.body;
    for (const s of ['three to five stages', 'At most two programs', 'What actually gets done', 'Never close a stage without his yes', 're-stage']) expect(body).toContain(s);
  });
});
