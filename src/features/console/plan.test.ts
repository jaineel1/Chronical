import { datedRepo } from '@/data/datedRepo';
import { beforeEach, describe, expect, it } from 'vitest';
import { dayLogRepo, profileRepo, resetAll, timetableRepo } from '@/data/repo';
import { runLog, runPlan } from './commands';
import { makeHost, TEST_DATE } from './testHost';

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('plan', () => {
  it('writes tomorrow at once, sorted, without exact duplicates', async () => {
    const { host, kept } = makeHost();
    const r = await runPlan(host, {
      date: 'tomorrow',
      blocks: [
        { start: '14:00', end: '15:30', text: 'Invoicing', pillar: 'Work' },
        { start: '6:30', end: '07:30', text: 'Gym', pillar: 'body' },
        { start: '14:00', end: '15:30', text: 'Invoicing' },
      ],
    });
    expect(r.date).toBe('2026-11-26');
    expect(r.plan).toEqual(['06:30-07:30 Gym', '14:00-15:30 Invoicing']);
    const plan = (await dayLogRepo.get('2026-11-26'))?.plan ?? [];
    expect(plan.map((b) => [b.start, b.end, b.text, b.pillar])).toEqual([
      ['06:30', '07:30', 'Gym', 'BODY'],
      ['14:00', '15:30', 'Invoicing', 'WORK'],
    ]);
    expect(kept).toEqual([{ shelf: 'plan', text: 'Plan for tomorrow: 06:30-07:30 Gym · 14:00-15:30 Invoicing' }]);
  });

  it('today keeps the blocks that already ended and replaces the rest', async () => {
    await dayLogRepo.update(TEST_DATE, {
      plan: [
        { id: 'a', start: '07:00', end: '08:00', text: 'Run', done: true },
        { id: 'b', start: '12:00', end: '14:00', text: 'Lunch and calls' },
        { id: 'c', start: '16:00', end: '17:00', text: 'Old idea' },
      ],
    });
    // 13:00: Run is over; Lunch and calls is still running, so it is replaced.
    const { host } = makeHost();
    const r = await runPlan(host, {
      date: 'today',
      blocks: [
        { start: '09:00', end: '10:00', text: 'Too late' },
        { start: '13:30', end: '15:00', text: 'Deep work' },
      ],
    });
    expect(r.keptFromEarlier).toBe(1);
    expect(r.plan).toEqual(['07:00-08:00 Run', '13:30-15:00 Deep work']);
    expect(r.problems).toEqual(['09:00-10:00 Too late is already over, so it was left out.']);
    const plan = (await dayLogRepo.get(TEST_DATE))?.plan ?? [];
    expect(plan.find((b) => b.id === 'a')?.done).toBe(true);
  });

  it('says which block sits on top of a class', async () => {
    // 2026-11-26 is a Thursday.
    await timetableRepo.add({ day: 4, start: '10:00', end: '12:00', title: 'DBMS lab', kind: 'lab' });
    await timetableRepo.add({ day: 4, start: '12:00', end: '12:30', title: 'Lunch break', kind: 'break' });
    const { host } = makeHost();
    const r = await runPlan(host, {
      date: '2026-11-26',
      blocks: [
        { start: '11:00', end: '13:00', text: 'Client call' },
        { start: '18:00', end: '19:00', text: 'Gym' },
      ],
    });
    expect(r.overlaps).toEqual(['11:00-13:00 Client call sits on top of DBMS lab (lab, 10:00-12:00).']);
  });

  it('says which block sits on top of something with a clock time that day', async () => {
    await datedRepo.add({ text: 'Call with the dental clinic', date: '2026-11-26', time: '10:00', kind: 'event' });
    await datedRepo.add({ text: 'Phone bill', date: '2026-11-26', kind: 'bill' });
    const done = await datedRepo.add({ text: 'Old meeting', date: '2026-11-26', time: '18:00', kind: 'event' });
    await datedRepo.setDone(done.id, true);
    const { host } = makeHost();
    const r = await runPlan(host, {
      date: '2026-11-26',
      blocks: [
        { start: '09:30', end: '10:30', text: 'Deep work' },
        { start: '18:00', end: '19:00', text: 'Gym' },
      ],
    });
    expect(r.overlaps).toEqual(['09:30-10:30 Deep work sits on top of Call with the dental clinic (fixed that day, 10:00-11:00).']);
  });

  it('refuses bad times, past dates and an empty plan, and says why', async () => {
    const { host } = makeHost();
    await expect(runPlan(host, { date: 'today', blocks: [{ start: '9am', end: '10am', text: 'Gym' }] })).rejects.toThrow(/HH:MM, 24-hour/);
    await expect(runPlan(host, { date: 'tomorrow', blocks: [{ start: '25:00', end: '26:00', text: 'X' }] })).rejects.toThrow(/HH:MM/);
    await expect(runPlan(host, { date: 'tomorrow', blocks: [{ start: '18:00', end: '17:00', text: 'Gym' }] })).rejects.toThrow(/start has to come first/);
    await expect(runPlan(host, { date: '2026-11-20', blocks: [{ start: '18:00', end: '19:00', text: 'Gym' }] })).rejects.toThrow(/already gone/);
    await expect(runPlan(host, { date: 'next week', blocks: [{ start: '18:00', end: '19:00', text: 'Gym' }] })).rejects.toThrow(/'today', 'tomorrow' or YYYY-MM-DD/);
    await expect(runPlan(host, { date: 'tomorrow' })).rejects.toThrow(/No blocks and no promises/);
    const half = await runPlan(host, { date: 'tomorrow', blocks: [{ start: '18:00', end: '19:00', text: 'Gym' }, { start: 'x', end: '19:00', text: 'Bad' }] });
    expect(half.plan).toEqual(['18:00-19:00 Gym']);
    expect(half.problems[0]).toMatch(/"Bad" needs start and end/);
  });
});

describe('promises', () => {
  it('are kept as talk quests on their day, once, and the log ticks them', async () => {
    const { host, kept } = makeHost();
    const r = await runPlan(host, { date: 'today', promises: [{ text: 'Call Mentor before 8', pillar: 'Mind' }, { text: 'call mentor before 8' }] });
    expect(r.promises).toEqual(['Call Mentor before 8']);
    expect(r.problems[0]).toMatch(/already on that day/);
    const quests = (await dayLogRepo.get(TEST_DATE))?.quests ?? [];
    expect(quests).toEqual([expect.objectContaining({ text: 'Call Mentor before 8', by: 'talk', pillar: 'MIND', done: false })]);
    expect(kept.at(-1)).toEqual({ shelf: 'plan', text: 'Promise for today: Call Mentor before 8' });

    await runLog(host, { quests: [{ text: 'mentor before 8', done: true }] });
    expect((await dayLogRepo.get(TEST_DATE))?.quests[0]?.done).toBe(true);
  });

  it('can be ticked days later, and a letter quest still ticks on its own day', async () => {
    await dayLogRepo.update('2026-11-22', { quests: [{ id: 'p', text: 'Send the proposal to Ishaan', done: false, by: 'talk' }] });
    await dayLogRepo.update('2026-11-24', { briefMd: 'x', quests: [{ id: 'q', text: 'Easy 5 km', done: false }] });
    const { host } = makeHost({ questDate: '2026-11-24' });
    await runLog(host, { quests: [{ text: 'proposal to Ishaan' }, { text: 'easy 5 km' }] });
    expect((await dayLogRepo.get('2026-11-22'))?.quests[0]?.done).toBe(true);
    expect((await dayLogRepo.get('2026-11-24'))?.quests[0]?.done).toBe(true);
  });
});

describe('after midnight belongs to the tail of the game day (T5)', () => {
  it('at 01:00, a plan for today from 01:30 to 02:30 is written, and stored as clock time', async () => {
    // 01:00 on the 26th is still the game day of the 25th (rollover 04:00).
    const { host } = makeHost({ now: new Date(2026, 10, 26, 1, 0) });
    const r = await runPlan(host, { date: 'today', blocks: [{ start: '00:30', end: '01:00', text: 'Over' }, { start: '01:30', end: '02:30', text: 'Study' }] });
    expect(r.plan).toEqual(['01:30-02:30 Study']);
    expect(r.problems).toEqual(['00:30-01:00 Over is already over, so it was left out.']);
    expect((await dayLogRepo.get(TEST_DATE))?.plan?.map((b) => [b.start, b.end])).toEqual([['01:30', '02:30']]);
  });

  it('at 22:00 a block can run past midnight, and after-midnight blocks sort after the evening', async () => {
    const { host } = makeHost({ now: new Date(2026, 10, 25, 22, 0) });
    const r = await runPlan(host, {
      date: 'today',
      blocks: [
        { start: '00:30', end: '01:30', text: 'Read' },
        { start: '23:00', end: '00:30', text: 'Edit the video' },
        { start: '22:00', end: '23:00', text: 'Call home' },
        { start: '03:00', end: '04:00', text: 'Late' },
      ],
    });
    expect(r.plan).toEqual(['22:00-23:00 Call home', '23:00-00:30 Edit the video', '00:30-01:30 Read', '03:00-04:00 Late']);
  });

  it('keeps a block that ended after midnight as past, and says what to do with one that crosses the rollover', async () => {
    await dayLogRepo.update(TEST_DATE, { plan: [{ id: 'a', start: '23:30', end: '00:30', text: 'Gaming' }] });
    const { host } = makeHost({ now: new Date(2026, 10, 26, 1, 0) });
    const r = await runPlan(host, { date: 'today', blocks: [{ start: '01:15', end: '02:00', text: 'Sleep prep' }] });
    expect(r.keptFromEarlier).toBe(1);
    expect(r.plan).toEqual(['23:30-00:30 Gaming', '01:15-02:00 Sleep prep']);
    await expect(runPlan(host, { date: 'today', blocks: [{ start: '03:00', end: '05:00', text: 'Run' }] })).rejects.toThrow(
      /runs past 04:00, when the game day ends: end it by 04:00 and put the rest on the next day's plan/,
    );
  });
});
