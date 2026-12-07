import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/data/db';
import { dayLogRepo, foodRepo, mealRepo, noteRepo, profileRepo, resetAll, routineLogRepo, routineRepo } from '@/data/repo';
import type { Pillar } from '@/data/types';
import { levelFromPoints } from '@/lib/game/level';
import {
  parseChange,
  runDecide,
  runLog,
  runPropose,
  runRemember,
  runSendNight,
  runShow,
  slotByClock,
  summarizeChange,
  voiceTools,
  type Kept,
  type PendingChange,
  type VoiceHost,
} from './commands';

const DATE = '2026-11-25';

function makeHost(over: Partial<VoiceHost> = {}) {
  const kept: Kept[] = [];
  let pending: PendingChange[] = [];
  const host: VoiceHost = {
    date: DATE,
    turn: 1,
    now: new Date(2026, 10, 25, 13, 0),
    navigate: vi.fn(),
    focusPillar: vi.fn(),
    requestNight: vi.fn(),
    getPending: () => pending,
    setPending: (next) => {
      pending = next;
    },
    keep: (k) => kept.push(k),
    ...over,
  };
  return { host, kept, pending: () => pending };
}

async function addRoutine(name: string, pillar: Pillar = 'BODY') {
  return routineRepo.create({ name, pillar, subStat: 'Strength', weight: 3, days: [], upside: '', cost: '', streak: 0, shields: 1, archived: false, sortOrder: 0 });
}

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('runLog', () => {
  it('keeps the micros of a meal, adds them to a saved meal that had none, and scales them back to its usual portion', async () => {
    const { host } = makeHost();
    const r = await runLog(host, { meals: [{ name: 'Paneer bhurji', slot: 'lunch', grams: 300, kcal: 500, proteinG: 26, micros: { calcium_mg: 450, iron_mg: 3, vitd_iu: 40, copper_mg: 1 } }] });
    expect(r.problems.join(' ')).toMatch(/Paneer bhurji: micros has no copper_mg/);
    const [meal] = await mealRepo.forDate(DATE);
    expect(meal?.nutrition).toMatchObject({ grams: 300, kcal: 500, micros: { calcium: 450, iron: 3, vitd: 1 } });
    expect((await db.foods.get(meal!.foodId))?.nutrition?.micros).toEqual({ calcium: 450, iron: 3, vitd: 1 });

    // A meal saved before micros were followed: his own macros stay, the micros come beside them.
    const dal = await foodRepo.ensure('Dal rice');
    await foodRepo.setNutrition(dal.id, { grams: 400, kcal: 520, proteinG: 18 }, 'you');
    await runLog(host, { meals: [{ name: 'Dal rice', slot: 'dinner', grams: 200, kcal: 999, micros: { iron_mg: 2, fiber_g: 4 } }] });
    const dinner = (await mealRepo.forDate(DATE)).find((m) => m.slot === 'dinner')!;
    expect(dinner.nutrition).toMatchObject({ grams: 200, kcal: 260, micros: { iron: 2, fiber: 4 } });
    expect(dinner.nutritionFrom).toBe('you');
    expect((await db.foods.get(dal.id))?.nutrition).toMatchObject({ grams: 400, kcal: 520, micros: { iron: 4, fiber: 8 } });
    expect((await db.foods.get(dal.id))?.nutritionFrom).toBe('you');
    // The next portion of it brings its micros along, scaled.
    await runLog(host, { meals: [{ name: 'Dal rice', slot: 'snack', grams: 100 }] });
    expect((await mealRepo.forDate(DATE)).find((m) => m.slot === 'snack')?.nutrition?.micros).toEqual({ iron: 1, fiber: 2 });
  });

  it('writes into an earlier day when day names one, marks every kept line with it, and leaves today alone', async () => {
    const gym = await addRoutine('Gym');
    const { host, kept } = makeHost();
    const result = await runLog(host, {
      day: 'yesterday',
      numbers: { sleepHours: 6, weightKg: 71.4 },
      routines: [{ name: 'gym', done: true }],
      meals: [{ name: 'Paneer wrap', kcal: 430 }],
      notes: ['Skipped the evening walk'],
      checks: { suppPm: true },
      bed: '23:40',
    });
    const y = '2026-11-24';
    const log = await dayLogRepo.get(y);
    expect(log?.sleepHours).toBe(6);
    expect(log?.weightKg).toBe(71.4);
    expect(log?.bedAt).toBe('23:40');
    expect((await routineLogRepo.forDate(y)).find((r) => r.routineId === gym.id)?.done).toBe(true);
    expect((await mealRepo.forDate(y)).map((m) => m.slot)).toEqual(['lunch']);
    expect((await noteRepo.forDate(y)).map((n) => n.text)).toEqual(['Skipped the evening walk']);
    const today = await dayLogRepo.get(DATE);
    expect(today?.sleepHours).toBeUndefined();
    expect(await routineLogRepo.forDate(DATE)).toEqual([]);
    expect(await mealRepo.forDate(DATE)).toEqual([]);
    expect(result.kept.length).toBeGreaterThan(5);
    for (const line of result.kept) expect(line).toMatch(/\(.*24 Nov.*\)$/);
    for (const k of kept) expect(k.text).toMatch(/24 Nov/);
  });

  it('corrects an earlier day: a number given again replaces the old one and done false unticks', async () => {
    const gym = await addRoutine('Gym');
    const { host } = makeHost();
    await runLog(host, { day: '2026-11-20', numbers: { steps: 4000 }, routines: [{ name: 'gym', done: true }] });
    await runLog(host, { day: '2026-11-20', numbers: { steps: 9100 }, routines: [{ name: 'gym', done: false }] });
    expect((await dayLogRepo.get('2026-11-20'))?.steps).toBe(9100);
    expect((await routineLogRepo.forDate('2026-11-20')).find((r) => r.routineId === gym.id)?.done).toBe(false);
  });

  it('refuses a day ahead, a day too far back and a day it cannot read, and writes nothing', async () => {
    const { host } = makeHost();
    await expect(runLog(host, { day: '2026-11-26', numbers: { steps: 100 } })).rejects.toThrow(/has not happened yet/);
    await expect(runLog(host, { day: '2025-11-24', numbers: { steps: 100 } })).rejects.toThrow(/more than 180 days back/);
    await expect(runLog(host, { day: 'last friday', numbers: { steps: 100 } })).rejects.toThrow(/'yesterday' or YYYY-MM-DD/);
    expect(await db.dayLogs.count()).toBe(0);
  });

  it('writes numbers, a routine, a meal with an estimate and a note in one call, and says where each went', async () => {
    const gym = await addRoutine('Gym');
    const { host, kept } = makeHost();
    const result = await runLog(host, {
      numbers: { sleepHours: 7.5, weightKg: '71,2', mood: 4, feltLine: 'steady' },
      routines: [{ name: 'the gym', done: true }],
      meals: [{ name: 'Dal and two rotis', kcal: 520, proteinG: 22 }],
      notes: ['Client call went well'],
    });

    const log = await dayLogRepo.get(DATE);
    expect(log).toMatchObject({ sleepHours: 7.5, weightKg: 71.2, mood: 4, feltLine: 'steady' });
    expect((await routineLogRepo.get(gym.id, DATE))?.done).toBe(true);
    const meals = await mealRepo.forDate(DATE);
    expect(meals).toHaveLength(1);
    expect(meals[0]).toMatchObject({ slot: 'lunch', nutrition: { kcal: 520, proteinG: 22 }, nutritionFrom: 'claude' });
    expect((await noteRepo.forDate(DATE)).map((n) => n.text)).toEqual(['Client call went well']);

    expect(result.problems).toEqual([]);
    expect(kept.every((k) => k.shelf === 'log')).toBe(true);
    expect(kept.map((k) => k.text)).toEqual(expect.arrayContaining(['Sleep 7.5 h', 'Weight 71.2 kg', 'Mood 4 of 5', 'Gym: done', 'Lunch: Dal and two rotis, about 520 kcal', 'Note: Client call went well']));
  });

  it('skips a number out of range and says so, keeping the rest', async () => {
    const { host } = makeHost();
    const result = await runLog(host, { numbers: { sleepHours: 40, steps: 8000 } });
    expect((await dayLogRepo.get(DATE))?.sleepHours).toBeUndefined();
    expect((await dayLogRepo.get(DATE))?.steps).toBe(8000);
    expect(result.problems[0]).toMatch(/between 0 and 24/);
  });

  it('throws what is wrong when nothing could be logged, so Claude can ask', async () => {
    await addRoutine('Skin routine AM');
    await addRoutine('Skin routine PM');
    const { host } = makeHost();
    await expect(runLog(host, { routines: [{ name: 'skin routine', done: true }] })).rejects.toThrow(/Skin routine AM or Skin routine PM/);
    await expect(runLog(host, {})).rejects.toThrow('Nothing to log was given.');
  });

  it('logs a contact with someone known, and reports someone new instead of creating them', async () => {
    const kavan = await db.people.put({ id: 'p1', createdAt: '2026-10-01T00:00:00.000Z', updatedAt: '2026-10-01T00:00:00.000Z', name: 'Kavan', circle: 'close', closeness: 5, wantCloser: false, contactEveryDays: 2 });
    expect(kavan).toBe('p1');
    const { host, kept } = makeHost();
    const result = await runLog(host, {
      contacts: [
        { name: 'kavan', kind: 'call', note: 'talked about the trip' },
        { name: 'Ishaan', circle: 'client', note: 'new lead from the gym' },
      ],
    });
    expect((await db.people.get('p1'))?.lastContact).toBe(DATE);
    expect((await db.people.toArray()).map((p) => p.name)).toEqual(['Kavan']);
    expect(result.problems[0]).toMatch(/"Ishaan" is not in your people.*add_person/);
    expect(kept.map((k) => k.shelf)).toEqual(['people']);
  });

  it('does not take "Raj" for Rajan', async () => {
    await db.people.put({ id: 'p2', createdAt: 'x', updatedAt: 'x', name: 'Rajan', circle: 'close', closeness: 5, wantCloser: false, contactEveryDays: 7 });
    const { host } = makeHost();
    await expect(runLog(host, { contacts: [{ name: 'Raj', kind: 'call' }] })).rejects.toThrow(/"Raj" is not in your people/);
    expect((await db.people.get('p2'))?.lastContact).toBeUndefined();
  });

  it('ticks a quest of the latest letter', async () => {
    await dayLogRepo.update('2026-11-24', { quests: [{ id: 'q1', text: 'Send the Carecay invoice', done: false }] });
    const { host } = makeHost({ questDate: '2026-11-24' });
    await runLog(host, { quests: [{ text: 'carecay invoice', done: true }] });
    expect((await dayLogRepo.get('2026-11-24'))?.quests[0]?.done).toBe(true);
  });

  it('picks the meal slot from the clock', () => {
    expect(slotByClock(new Date(2026, 10, 25, 8))).toBe('breakfast');
    expect(slotByClock(new Date(2026, 10, 25, 13))).toBe('lunch');
    expect(slotByClock(new Date(2026, 10, 25, 20))).toBe('dinner');
    expect(slotByClock(new Date(2026, 10, 25, 23))).toBe('snack');
  });
});

describe('runRemember', () => {
  it('keeps facts and links in the mind web', async () => {
    const { host, kept } = makeHost();
    await runRemember(host, {
      facts: [{ type: 'person', label: 'Rajan', fact: 'Mentor and partner in both ventures.' }],
      links: [{ from: 'Rajan', to: 'Carecay Cars', relation: 'founded' }],
    });
    const nodes = await db.webNodes.toArray();
    expect(nodes.find((n) => n.label === 'Rajan')?.facts.at(-1)).toEqual({ date: DATE, text: 'Mentor and partner in both ventures.' });
    expect(await db.webEdges.count()).toBe(1);
    expect(kept.map((k) => k.shelf)).toEqual(['memory', 'memory']);
  });

  it('throws when a fact has no sentence', async () => {
    const { host } = makeHost();
    await expect(runRemember(host, { facts: [{ type: 'topic', label: 'Sleep' }] })).rejects.toThrow(/label and a sentence/);
  });
});

describe('runShow', () => {
  it('opens a screen and focuses a pillar', () => {
    const { host, kept } = makeHost();
    runShow(host, { screen: 'map', pillar: 'body' });
    expect(host.navigate).toHaveBeenCalledWith('/map');
    expect(host.focusPillar).toHaveBeenCalledWith('BODY');
    expect(kept.map((k) => k.text)).toEqual(['Showing Body', 'Opened the Map']);
  });

  it('throws for a screen that does not exist', () => {
    const { host } = makeHost();
    expect(() => runShow(host, { screen: 'bank' })).toThrow(/no screen called bank/);
  });
});

describe('propose and decide', () => {
  it('changes nothing until a later message confirms', async () => {
    const { host, kept, pending } = makeHost();
    const { proposed } = await runPropose(host, {
      changes: [
        { kind: 'add_routine', name: 'Read 20 pages', pillar: 'Mind', subStat: 'learning', weight: 2, days: [1, 3, 5], window: '21:30-22:00' },
        { kind: 'set_targets', targets: { sleepHours: 7.5, steps: 8000 } },
      ],
    });
    expect(proposed).toEqual(['1. Add the routine "Read 20 pages" (Mind/Learning, weight 2, Mon, Wed, Fri, 21:30-22:00)', '2. Set daily targets: 8,000 steps, 7.5 h sleep']);
    expect(await routineRepo.listActive()).toHaveLength(0);

    // Claude confirming inside the message that proposed is refused.
    await expect(runDecide(host, { yes: true })).rejects.toThrow(/Ask for a yes first/);
    expect(pending()).toHaveLength(2);

    host.turn = 2;
    const done = await runDecide(host, { yes: true });
    expect(done.applied).toHaveLength(2);
    const routines = await routineRepo.listActive();
    expect(routines[0]).toMatchObject({ name: 'Read 20 pages', pillar: 'MIND', subStat: 'Learning', weight: 2, days: [1, 3, 5] });
    expect((await profileRepo.get())?.settings.targets).toMatchObject({ sleepHours: 7.5, steps: 8000 });
    expect(pending()).toEqual([]);
    expect(kept.filter((k) => k.shelf === 'game')).toHaveLength(2);
  });

  it('drops proposals on a no', async () => {
    const { host, pending } = makeHost();
    await runPropose(host, { changes: [{ kind: 'add_goal', title: 'Ten paying clients', pillar: 'Work', targetDate: '2027-03-31' }] });
    expect(await runDecide(host, { yes: false })).toEqual({ dropped: ['Add the goal "Ten paying clients" (Work, by Wednesday, 31 March)'] });
    expect(pending()).toEqual([]);
    expect(await db.goals.count()).toBe(0);
  });

  it('sets current stats: a new skill, an existing one and a sub-stat level', async () => {
    await db.skills.put({ id: 's1', createdAt: 'x', updatedAt: 'x', name: 'Running', pillar: 'BODY', level: 40, hours: 0, milestones: [], sortOrder: 0 });
    const { host } = makeHost();
    await runPropose(host, {
      changes: [
        { kind: 'rate_skill', name: 'running', level: 55, why: '5 km in 27 minutes' },
        { kind: 'rate_skill', name: 'Sales', pillar: 'Work', level: 30 },
        { kind: 'set_substat', pillar: 'Body', subStat: 'strength', level: 12 },
      ],
    });
    host.turn = 2;
    // The old shape still works.
    await runDecide(host, { decision: 'confirm' });
    const skills = await db.skills.toArray();
    expect(skills.find((s) => s.id === 's1')?.level).toBe(55);
    expect(skills.find((s) => s.name === 'Sales')).toMatchObject({ pillar: 'WORK', level: 30 });
    const strength = (await db.subStatState.toArray()).find((s) => s.pillar === 'BODY' && s.name === 'Strength');
    expect(levelFromPoints(strength!.points)).toBeCloseTo(12);
  });

  it('refuses proposals it cannot read, with the reason', async () => {
    await addRoutine('Gym');
    const ctx = { routines: await routineRepo.listActive(), skills: [] };
    expect(parseChange({ kind: 'add_routine', name: 'gym', pillar: 'Body' }, ctx)).toBe('There is already a routine called gym.');
    expect(parseChange({ kind: 'add_routine', name: 'Stretch' }, ctx)).toMatch(/needs a pillar/);
    expect(parseChange({ kind: 'rate_skill', name: 'Chess', level: 140 }, ctx)).toMatch(/between 1 and 100/);
    expect(parseChange({ kind: 'set_substat', pillar: 'Mind', subStat: 'Strength', level: 5 }, ctx)).toMatch(/Calm, Connection, Learning, Reflection/);
    expect(parseChange({ kind: 'delete_everything' }, ctx)).toMatch(/no change called/);
    const archive = parseChange({ kind: 'archive_routine', name: 'gym' }, ctx);
    expect(typeof archive === 'string' ? archive : summarizeChange(archive)).toBe('Archive the routine "Gym"');
  });
});

describe('voiceTools', () => {
  it('offers the tools in priority order, each small enough for the host, with a working execute', async () => {
    const { host } = makeHost();
    const tools = voiceTools(host);
    expect(tools.map((t) => t.name)).toEqual(['log', 'plan', 'propose', 'decide', 'remember', 'look', 'show', 'send_night_log']);
    for (const t of tools) {
      expect(t.description.length).toBeGreaterThan(20);
      expect(new TextEncoder().encode(t.description).length).toBeLessThanOrEqual(1024);
      expect(t.inputSchema).toBeDefined();
      expect(new TextEncoder().encode(JSON.stringify(t.inputSchema)).length).toBeLessThanOrEqual(4096);
    }
    expect(tools.find((t) => t.name === 'send_night_log')!.inputSchema).toEqual({ type: 'object', properties: {} });
    expect(await tools[7]!.execute({})).toMatch(/will be sent once this answer is finished/);
    expect(host.requestNight).toHaveBeenCalled();
    await tools[0]!.execute({ numbers: { waterL: 2 } });
    expect((await dayLogRepo.get(DATE))?.waterL).toBe(2);
  });

  it('refuses to send the night when tonight\'s letter is already in', async () => {
    await dayLogRepo.update(DATE, { briefMd: 'Dear you.' });
    const { host } = makeHost();
    await expect(runSendNight(host)).rejects.toThrow(/already in/);
    expect(host.requestNight).not.toHaveBeenCalled();
  });
});

describe('log reads true and false as given (T4)', () => {
  it('"false" as a string is not done, and an unreadable done is refused', async () => {
    const gym = await routineRepo.create({ name: 'Gym', pillar: 'BODY', subStat: 'Strength', weight: 3, days: [], upside: '', cost: '', streak: 0, shields: 1, archived: false, sortOrder: 0 });
    const { host } = makeHost();
    const r = await runLog(host, { routines: [{ name: 'Gym', done: 'false' }], numbers: { phoneFreeEvening: 'true' } });
    expect(r.kept).toEqual(['Phone-free evening', 'Gym: not done']);
    expect((await routineLogRepo.forDate(host.date)).find((l) => l.routineId === gym.id)?.done).toBe(false);
    const bad = await runLog(host, { routines: [{ name: 'Gym', done: 'maybe' }], notes: ['x'] });
    expect(bad.problems).toEqual(['done for "Gym" is true or false; maybe was not logged.']);
  });
});
