import { beforeEach, describe, expect, it } from 'vitest';
import { dayLogRepo, profileRepo, resetAll } from '@/data/repo';
import { runLog } from './commands';
import { TEST_DATE, makeHost } from './testHost';

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

async function plan(blocks: { start: string; end: string; text: string }[]) {
  await dayLogRepo.ensure(TEST_DATE);
  await dayLogRepo.update(TEST_DATE, { plan: blocks.map((b, i) => ({ id: `b${i}`, ...b })) });
}

const doneOf = async () => Object.fromEntries(((await dayLogRepo.get(TEST_DATE))?.plan ?? []).map((b) => [b.text, b.done === true]));

describe('log blocks', () => {
  it('ticks a block of today\'s plan by its text, and unticks one', async () => {
    await plan([
      { start: '09:00', end: '11:00', text: 'Deep work on the agency site' },
      { start: '18:00', end: '19:00', text: 'Gym' },
    ]);
    const h = makeHost();
    const r = await runLog(h.host, { blocks: [{ text: 'deep work', done: true }, { text: 'Gym' }] });
    expect(await doneOf()).toEqual({ 'Deep work on the agency site': true, Gym: true });
    expect(r.kept).toEqual(['Block done: 09:00-11:00 Deep work on the agency site', 'Block done: 18:00-19:00 Gym']);
    expect(h.kept.map((k) => k.shelf)).toEqual(['plan', 'plan']);
    await runLog(h.host, { blocks: [{ text: 'gym', done: false }] });
    expect((await doneOf()).Gym).toBe(false);
  });

  it('reports a block that is not there, a bad done, and no plan at all', async () => {
    const h = makeHost();
    await expect(runLog(h.host, { blocks: [{ text: 'Gym' }] })).rejects.toThrow(/no plan for today/);
    await plan([{ start: '18:00', end: '19:00', text: 'Gym' }]);
    await expect(runLog(h.host, { blocks: [{ text: 'Swim' }] })).rejects.toThrow(/no block like "Swim"/);
    await expect(runLog(h.host, { blocks: [{ text: 'Gym', done: 'maybe' }] })).rejects.toThrow(/true or false/);
    expect((await doneOf()).Gym).toBe(false);
  });

  it('never guesses between two blocks that match as well', async () => {
    await plan([
      { start: '09:00', end: '10:00', text: 'Study OS' },
      { start: '15:00', end: '16:00', text: 'Study DBMS' },
    ]);
    await expect(runLog(makeHost().host, { blocks: [{ text: 'study' }] })).rejects.toThrow(/could be .* ask which/);
    expect(await doneOf()).toEqual({ 'Study OS': false, 'Study DBMS': false });
  });
});
