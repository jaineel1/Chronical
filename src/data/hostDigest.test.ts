import { beforeEach, describe, expect, it } from 'vitest';
import { datedRepo } from './datedRepo';
import { FakeHostStore } from './hostDbFake';
import { DIGEST_CAPS, DIGEST_KEYS, DIGEST_MAX_BYTES, DIGEST_TEXT_CHARS, RECENT_CHARS, buildDigest, fitDigest, recentLine, digestKey, forgetHostDigest, hostSyncDigest, stageLine, type HostDigest } from './hostDigest';
import { db } from './db';
import { dayLogRepo, foodRepo, mealRepo, profileRepo, resetAll, routineLogRepo, routineRepo, stamp, timetableRepo } from './repo';
import { seedDemo } from './seed';
import type { Goal, Milestone } from './types';
import { addDays, todayKey, weekdayOf } from '@/lib/dates';

const PATH = 'data/users/u1/digest';
const strings = (d: HostDigest) => [d.name, d.week, d.stage, d.kept, ...d.late, ...d.today, ...d.routinesLeft, ...d.tomorrow, ...d.done, ...d.plan, ...d.soon, ...(d.brief ?? [])];

describe('buildDigest on the demo', () => {
  beforeEach(async () => {
    await seedDemo();
  });

  it('says what is late, today, tomorrow and this week, in plain short lines', async () => {
    const d = (await buildDigest())!;
    const today = todayKey((await profileRepo.get())!.settings.rolloverHour);
    expect(d.day).toBe(today);
    expect(d.dayNo).toBe(23);
    expect(d.name).toBe('Jaineel');
    expect(d.late).toContain('follow-up: Send two references to the cafe owner (2 days late)');
    expect(d.tomorrow).toEqual(['10:00 event: Call with the dental clinic']);
    // The six days after tomorrow, each with its day.
    expect(d.soon.some((s) => /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{1,2} [A-Z][a-z]{2} deadline: Booking page for the dental clinic$/.test(s))).toBe(true);
    expect(d.soon).not.toContain(d.tomorrow[0]);
    expect(d.done).toEqual([]);
    for (const line of d.plan) expect(line).toMatch(/^\d{2}:\d{2}-\d{2}:\d{2} \S/);
    expect([...d.plan].sort((a, b) => a.slice(0, 5).localeCompare(b.slice(0, 5)))).toEqual(d.plan);
    expect(d.week).toBe('6 h of work due in the next 7 days');
    expect(d.stage).toMatch(/^Invoicing module: stage 3 of 3, Send and track, 5 days left$/);
    expect(d.routinesLeft.length).toBeLessThanOrEqual(DIGEST_CAPS.routinesLeft);
    expect(d.doneToday).toBeGreaterThanOrEqual(0);
    expect(d.cardsDue).toBeGreaterThan(0);
    expect(typeof d.jots).toBe('number');
    expect(d.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    for (const s of strings(d)) expect(s.length).toBeLessThanOrEqual(DIGEST_TEXT_CHARS);
    expect(new TextEncoder().encode(JSON.stringify(d)).length).toBeLessThan(DIGEST_MAX_BYTES);
  });

  it('gives today\'s food: calories and macros so far, portions, and his targets', async () => {
    // Nothing eaten today and no target set: the field is left out.
    expect((await buildDigest())!.food).toBeUndefined();
    await profileRepo.updateSettings({ targets: { kcal: 2200 } });
    expect((await buildDigest())!.food).toEqual({ kcal: 0, protein: 0, carbs: 0, fat: 0, portions: 0, kcalTarget: 2200 });
    const today = todayKey(4);
    const food = await foodRepo.ensure('Paneer bhurji');
    await foodRepo.setNutrition(food.id, { grams: 300, kcal: 540.4, proteinG: 28.2, carbsG: 46, fatG: 26.6 }, 'claude');
    const saved = (await db.foods.get(food.id))!;
    await mealRepo.addPortion(today, saved, 'lunch', {});
    await mealRepo.addPortion(today, saved, 'dinner', { grams: 150 });
    await mealRepo.addPortion(addDays(today, -1), saved, 'dinner', {});
    await profileRepo.updateSettings({ targets: { kcal: 2200, proteinG: 140 } });
    expect((await buildDigest())!.food).toEqual({ kcal: 811, protein: 42, carbs: 69, fat: 40, portions: 2, kcalTarget: 2200, proteinTarget: 140 });
    expect(DIGEST_KEYS).toContain('food');
  });

  it('carries the most urgent lines of the brief: late and due first, then coming up, five at most', async () => {
    const d = (await buildDigest())!;
    expect(d.brief!.length).toBeGreaterThan(0);
    expect(d.brief!.length).toBeLessThanOrEqual(DIGEST_CAPS.brief);
    expect(d.brief![0]).toMatch(/\(\d+ days? late\)$/);
    expect(d.brief).toContain('Send two references to the cafe owner (2 days late)');
    expect(DIGEST_KEYS).toContain('brief');
    expect(digestKey(d as unknown as Record<string, unknown>)).toContain('cafe owner (2 days late)');
  });

  it('adds the morning fields: yesterday missed, the first timed thing, the last 7 days and the week line', async () => {
    const d = (await buildDigest())!;
    const today = d.day;
    expect(DIGEST_MAX_BYTES).toBe(4000);
    for (const k of ['yesterdayMissed', 'first', 'recent', 'weekLine'] as const) expect(DIGEST_KEYS).toContain(k);
    expect(d.yesterdayMissed!.length).toBeGreaterThan(0);
    expect(d.yesterdayMissed!.length).toBeLessThanOrEqual(DIGEST_CAPS.yesterdayMissed);
    expect(d.yesterdayMissed).toContain('progress photo');
    expect(d.first).toMatch(/^\d{2}:\d{2}/);
    expect(d.recent).toHaveLength(7);
    for (const l of d.recent!) expect(l.length).toBeLessThanOrEqual(RECENT_CHARS);
    // Yesterday first, with the demo's weight and sleep.
    expect(d.recent![0]).toMatch(/^[A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2}: routines \d+\/\d+, 72\.4 kg, sleep 6\.5 h, screen 130m/);
    expect(d.recent![0]!.startsWith(`${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][weekdayOf(addDays(today, -1))]} `)).toBe(true);
    expect(d.weekLine).toMatch(/^Week of Mon \d{1,2} [A-Z][a-z]{2}: checks \d+ of \d+ hit, weight [+-]?\d/);
    expect(new TextEncoder().encode(JSON.stringify(d)).length).toBeLessThanOrEqual(DIGEST_MAX_BYTES);
  });

  it('keeps money out of the new fields with excludeMoney', async () => {
    await profileRepo.updateSettings({ excludeMoney: true });
    const d = (await buildDigest())!;
    expect(JSON.stringify([d.recent, d.weekLine, d.first, d.yesterdayMissed])).not.toMatch(/₹|money/i);
  });

  it('puts timed items first, then untimed ones, then promises', async () => {
    const today = todayKey((await profileRepo.get())!.settings.rolloverHour);
    await datedRepo.add({ text: 'Pick up the parcel', date: today });
    await datedRepo.add({ text: 'Dentist', date: today, time: '16:30', kind: 'event' });
    await dayLogRepo.ensure(today);
    await dayLogRepo.update(today, { quests: [{ id: 'p1', pillar: 'WORK', text: 'Send the Carecay invoice', done: false, by: 'talk' }] });
    const d = (await buildDigest())!;
    expect(d.today.slice(0, 3)).toEqual(['16:30 event: Dentist', 'other: Pick up the parcel', 'promised: Send the Carecay invoice']);
  });

  it('gives the clock of the day: timetable, plan blocks and routine windows in order, done ones marked', async () => {
    const today = todayKey((await profileRepo.get())!.settings.rolloverHour);
    const stretch = await routineRepo.create({ name: 'Stretch', pillar: 'BODY', subStat: 'Strength', weight: 1, days: [], window: '05:00-05:15', upside: '', cost: '', streak: 0, shields: 1, archived: false, sortOrder: -1 });
    await timetableRepo.add({ day: weekdayOf(today), start: '11:15', end: '12:15', title: 'Operating Systems', kind: 'class', room: 'C-204' });
    await timetableRepo.add({ day: weekdayOf(today), start: '12:15', end: '13:00', title: 'Lunch', kind: 'break' });
    await dayLogRepo.ensure(today);
    await dayLogRepo.update(today, {
      plan: [
        { id: 'b1', start: '14:00', end: '15:00', text: 'Quote ₹25,000 to the cafe', done: true },
        { id: 'b2', start: '15:00', end: '16:00', text: 'Revise sorting' },
      ],
    });

    let d = (await buildDigest())!;
    expect(d.plan[0]).toBe('05:00-05:15 Stretch');
    expect(d.plan).toContain('11:15-12:15 Operating Systems');
    expect(d.plan).toContain('14:00-15:00 Quote ₹25,000 to the cafe (done)');
    expect(d.plan).toContain('15:00-16:00 Revise sorting');
    // A break is free time, and a timed dated item is in `today` already.
    expect(d.plan.join('|')).not.toContain('Lunch');
    expect(d.done).not.toContain('Stretch');

    await routineLogRepo.set(stretch.id, today, true);
    d = (await buildDigest())!;
    expect(d.plan[0]).toBe('05:00-05:15 Stretch (done)');
    expect(d.done).toContain('Stretch');
    expect(d.routinesLeft).not.toContain('Stretch');
    expect(d.doneToday).toBeGreaterThanOrEqual(1);

    await profileRepo.updateSettings({ excludeMoney: true });
    d = (await buildDigest())!;
    expect(d.plan).toContain('14:00-15:00 Quote [amount] to the cafe (done)');
  });

  it('leaves out bills and the money area with excludeMoney, and takes amounts out of free text', async () => {
    const today = todayKey((await profileRepo.get())!.settings.rolloverHour);
    await datedRepo.add({ text: 'Pay rent', date: today, kind: 'bill' });
    await datedRepo.add({ text: 'Check the SIP', date: addDays(today, 1), area: 'money' });
    await datedRepo.add({ text: 'Quote ₹25,000 to the cafe', date: today });
    let d = (await buildDigest())!;
    expect(JSON.stringify(d)).toContain('Pay rent');
    expect(JSON.stringify(d)).toContain('Check the SIP');
    expect(JSON.stringify(d)).toContain('₹25,000');

    await profileRepo.updateSettings({ excludeMoney: true });
    d = (await buildDigest())!;
    const text = JSON.stringify(d);
    expect(text).not.toContain('Pay rent');
    expect(text).not.toContain('Check the SIP');
    expect(text).not.toContain('₹25,000');
    expect(text).not.toContain('25,000');
    expect(text).toContain('Quote [amount]');
    // The demo's phone bill (money area) would show in the week's hours or tomorrow, never here.
    expect(text).not.toContain('Phone bill');
  });

  it('stays under 4 KB however much is open', async () => {
    const today = todayKey((await profileRepo.get())!.settings.rolloverHour);
    for (let i = 0; i < 30; i++) {
      await datedRepo.add({ text: `${'A long line about something that matters a lot '.repeat(3)} ${i}`, date: i % 2 ? today : addDays(today, i % 3 ? 1 : -1), time: '09:00' });
    }
    const d = (await buildDigest())!;
    expect(d.today.length).toBeLessThanOrEqual(DIGEST_CAPS.today);
    expect(d.late.length).toBeLessThanOrEqual(DIGEST_CAPS.late);
    expect(d.recent!.length).toBeLessThanOrEqual(DIGEST_CAPS.recent);
    expect(new TextEncoder().encode(JSON.stringify(d)).length).toBeLessThanOrEqual(DIGEST_MAX_BYTES);
    for (const s of strings(d)) expect(s.length).toBeLessThanOrEqual(DIGEST_TEXT_CHARS);
  });
});

describe('recentLine', () => {
  it('leaves out what was not logged and stays within 70 characters', () => {
    expect(recentLine('2026-11-30', { done: 5, of: 7, weightKg: 72.4, sleepHours: 6.5, screenMin: 130, meals: 3 })).toBe('Mon 30 Nov: routines 5/7, 72.4 kg, sleep 6.5 h, screen 130m, meals 3');
    expect(recentLine('2026-11-30', { done: 0, of: 0, meals: 0 })).toBe('Mon 30 Nov: nothing logged');
    expect(recentLine('2026-11-30', { done: 0, of: 3, weightKg: 72, meals: 0 })).toBe('Mon 30 Nov: routines 0/3, 72 kg');
    const long = recentLine('2026-11-25', { done: 10, of: 12, weightKg: 100.4, sleepHours: 6.5, screenMin: 130, meals: 3 });
    expect(long.length).toBeLessThanOrEqual(RECENT_CHARS);
    expect(long).toContain('100.4 kg');
  });
});

describe('fitDigest', () => {
  it('drops recent first, oldest day first, before any other list', async () => {
    await seedDemo();
    const d = (await buildDigest())!;
    const filler = Array.from({ length: 12 }, (_, i) => `${'x'.repeat(110)} ${i}`);
    const big = fitDigest({ ...d, plan: [...filler], today: filler.slice(0, 8), soon: filler.slice(0, 6), recent: ['newest', ...Array.from({ length: 6 }, (_, i) => `${'y'.repeat(69)}${i}`)] });
    expect(new TextEncoder().encode(JSON.stringify(big)).length).toBeLessThanOrEqual(DIGEST_MAX_BYTES);
    expect(big.recent!.length).toBeLessThan(7);
    if (big.recent!.length) expect(big.recent![0]).toBe('newest');
    if (big.plan.length < 12) expect(big.recent).toEqual([]);
  });
});

describe('buildDigest with no game', () => {
  it('is undefined', async () => {
    await resetAll();
    expect(await buildDigest()).toBeUndefined();
  });
});

describe('stageLine', () => {
  const goal = (g: Partial<Goal>) => ({ ...stamp<Goal>({ pillar: 'WORK', title: 'G', why: '', status: 'active', ...g } as Goal) });
  const ms = (m: Partial<Milestone>) => stamp<Milestone>({ goalId: 'g', title: 'S', ...m } as Milestone);

  it('names the running stage that ends soonest, and nothing when none runs', () => {
    const a = { ...goal({ title: 'Long one' }), id: 'a' };
    const b = { ...goal({ title: 'Short one' }), id: 'b' };
    const list = [
      ms({ goalId: 'a', title: 'Base', from: '2026-11-20', dueDate: '2026-12-20' }),
      ms({ goalId: 'b', title: 'Sprint', from: '2026-11-25', dueDate: '2026-11-27' }),
      ms({ goalId: 'b', title: 'Next', from: '2026-11-28', dueDate: '2026-12-05' }),
    ];
    expect(stageLine([a, b], list, '2026-11-26')).toBe('Short one: stage 1 of 2, Sprint, 1 day left');
    expect(stageLine([a, b], list, '2026-11-27')).toBe('Short one: stage 1 of 2, Sprint, ends today');
    expect(stageLine([{ ...b, status: 'paused' }], list, '2026-11-26')).toBe('');
    expect(stageLine([a], list, '2026-11-01')).toBe('');
  });
});

describe('hostSyncDigest', () => {
  let store: FakeHostStore;

  beforeEach(async () => {
    await seedDemo();
    forgetHostDigest();
    store = new FakeHostStore();
  });

  it('writes once, then nothing while the content is the same, then again when it changes', async () => {
    const s = { db: store.device().db, userId: 'u1' };
    expect(await hostSyncDigest(s)).toBe(true);
    const first = store.docs.get(PATH)!;
    expect(first.at).toEqual(expect.any(String));
    expect(first.name).toBe('Jaineel');
    const sets = store.counts.set;
    const gets = store.counts.get;

    expect(await hostSyncDigest(s)).toBe(false);
    expect(store.counts.set).toBe(sets);
    // Unchanged content from this page's memory: not even a read.
    expect(store.counts.get).toBe(gets);

    const today = todayKey((await profileRepo.get())!.settings.rolloverHour);
    await datedRepo.add({ text: 'Dentist', date: today, time: '16:30', kind: 'event' });
    expect(await hostSyncDigest(s)).toBe(true);
    expect(store.counts.set).toBe(sets + 1);
    expect(store.docs.get(PATH)!.today).toContain('16:30 event: Dentist');
  });

  it('does not rewrite what another device already wrote', async () => {
    const built = (await buildDigest())!;
    store.docs.set(PATH, { ...built, at: '2026-01-01T00:00:00.000Z' });
    const s = { db: store.device().db, userId: 'u1' };
    expect(await hostSyncDigest(s)).toBe(false);
    expect(store.counts.set).toBe(0);
    expect(store.docs.get(PATH)!.at).toBe('2026-01-01T00:00:00.000Z');
  });

  it('calls while one runs make one more after it, not one each', async () => {
    const s = { db: store.device().db, userId: 'u1' };
    let builds = 0;
    const build = async () => {
      builds++;
      return buildDigest();
    };
    await Promise.all([hostSyncDigest(s, build), hostSyncDigest(s, build), hostSyncDigest(s, build)]);
    expect(builds).toBe(2);
    expect(store.counts.set).toBe(1);
  });

  it('compares content only: `at` does not count', () => {
    const d = { day: '2026-11-26', name: 'J', late: [], at: 'x' };
    expect(digestKey(d)).toBe(digestKey({ ...d, at: 'y' }));
    expect(digestKey(d)).not.toBe(digestKey({ ...d, name: 'K' }));
    // A digest written before the clock of the day was added is not the same content as one with it.
    expect(digestKey(d)).not.toBe(digestKey({ ...d, plan: [] }));
    expect(digestKey({ ...d, plan: ['09:00-10:00 Gym'] })).not.toBe(digestKey({ ...d, plan: ['09:00-10:00 Gym (done)'] }));
    expect(digestKey({ ...d, soon: ['Mon 30 Nov exam: OS'] })).not.toBe(digestKey({ ...d, soon: [] }));
    expect(digestKey({ ...d, done: ['Gym'] })).not.toBe(digestKey({ ...d, done: [] }));
  });
});


describe('asks: reminders for the assistant outside the page', () => {
  beforeEach(async () => {
    await resetAll();
    await profileRepo.ensure('Jaineel');
  });

  it('lists dated items filed as "Remind: ..." in the next 7 days, soonest first, and nothing else', async () => {
    const today = todayKey(4);
    await datedRepo.add({ text: 'Remind: call the consultant', date: addDays(today, 1), time: '17:30', kind: 'event' });
    await datedRepo.add({ text: 'Duet: check the Carecay inbox', date: today, time: '09:00', kind: 'event' });
    await datedRepo.add({ text: 'Remind: renew the gym pass', date: addDays(today, 20) });
    await datedRepo.add({ text: 'Dentist', date: today, time: '16:30', kind: 'event' });
    const d = (await buildDigest(new Date()))!;
    expect(d.asks).toEqual([`${today} 09:00 check the Carecay inbox`, `${addDays(today, 1)} 17:30 call the consultant`]);
    expect(DIGEST_KEYS).toContain('asks');
  });
});
