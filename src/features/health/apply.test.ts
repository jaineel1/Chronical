import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/data/db';
import { dayLogRepo, profileRepo, resetAll } from '@/data/repo';
import { trackerRepo } from '@/data/trackerRepo';
import { HEALTH_NOTE, applyHealthLine, healthDayText, healthDays } from './apply';

const TODAY = '2026-11-30';
const FULL = 'health 2026-11-30 steps=11352 sleep=6.5 weight=72.4 active=520 resting=58 workout=62 distance=7.2';

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

async function snapshot() {
  const logs = await db.dayLogs.toArray();
  const entries = await db.trackerEntries.toArray();
  const trackers = await db.trackers.toArray();
  return JSON.stringify({ logs, entries, trackers });
}

describe('applyHealthLine', () => {
  it('returns null for text that is not a Health line', async () => {
    expect(await applyHealthLine('health is fine', { today: TODAY })).toBeNull();
    expect(await applyHealthLine('walked 5 km', { today: TODAY })).toBeNull();
    expect(await db.dayLogs.count()).toBe(0);
  });

  it('files day-log numbers and tracker readings', async () => {
    const r = await applyHealthLine(FULL, { today: TODAY });
    expect(r).toMatchObject({ ok: true, date: TODAY, refused: [], changed: 7 });
    expect(r?.kept).toHaveLength(7);
    const log = await dayLogRepo.get(TODAY);
    expect(log).toMatchObject({ steps: 11352, sleepHours: 6.5, weightKg: 72.4, workoutMin: 62 });
    expect(log?.fromHealth).toEqual({ steps: 11352, sleepHours: 6.5, weightKg: 72.4, workoutMin: 62 });
    for (const [name, value, unit] of [['Active energy', 520, 'kcal'], ['Resting heart rate', 58, 'bpm'], ['Distance', 7.2, 'km']] as const) {
      const t = await trackerRepo.byName(name);
      expect(t?.unit).toBe(unit);
      const e = await trackerRepo.entries(t!.id);
      expect(e.map((x) => [x.date, x.value, x.note])).toEqual([[TODAY, value, HEALTH_NOTE]]);
    }
  });

  it('the same line twice changes nothing', async () => {
    await applyHealthLine(FULL, { today: TODAY });
    const before = await snapshot();
    const r = await applyHealthLine(FULL, { today: TODAY });
    expect(r?.changed).toBe(0);
    expect(r?.kept).toHaveLength(7);
    expect(await snapshot()).toBe(before);
  });

  it('a later line the same day replaces Health\'s own numbers', async () => {
    await applyHealthLine('health steps=4000 resting=60', { today: TODAY });
    const r = await applyHealthLine('health steps=9000 resting=57', { today: TODAY });
    expect(r?.changed).toBe(2);
    expect((await dayLogRepo.get(TODAY))?.steps).toBe(9000);
    const t = await trackerRepo.byName('Resting heart rate');
    expect((await trackerRepo.entries(t!.id)).map((e) => e.value)).toEqual([57]);
  });

  it('never writes over a number he typed', async () => {
    await dayLogRepo.update(TODAY, { weightKg: 73 });
    const r = await applyHealthLine('health weight=72.4 steps=100', { today: TODAY });
    expect(r?.refused).toEqual(['weight 72.4 kg: you entered 73 that day, kept yours']);
    expect(r?.kept).toEqual(['steps 100']);
    const log = await dayLogRepo.get(TODAY);
    expect(log?.weightKg).toBe(73);
    expect(log?.fromHealth).toEqual({ steps: 100 });
  });

  it('a number Health wrote and he then changed is his', async () => {
    await applyHealthLine('health sleep=6', { today: TODAY });
    await dayLogRepo.update(TODAY, { sleepHours: 7.5 });
    const r = await applyHealthLine('health sleep=6.2', { today: TODAY });
    expect(r?.refused[0]).toContain('kept yours');
    expect((await dayLogRepo.get(TODAY))?.sleepHours).toBe(7.5);
  });

  it('the same number he typed counts as already there', async () => {
    await dayLogRepo.update(TODAY, { steps: 500 });
    const r = await applyHealthLine('health steps=500', { today: TODAY });
    expect(r).toMatchObject({ ok: true, kept: ['steps 500 (already there)'], changed: 0 });
  });

  it('never replaces a tracker reading he entered', async () => {
    const { tracker } = await trackerRepo.ensure({ name: 'Distance', unit: 'km' });
    await trackerRepo.addEntry(tracker.id, { date: TODAY, value: 5, note: 'morning run' });
    const r = await applyHealthLine('health distance=7.2', { today: TODAY });
    expect(r?.ok).toBe(false);
    expect(r?.refused[0]).toContain('kept yours');
    expect((await trackerRepo.entries(tracker.id)).map((e) => e.value)).toEqual([5]);
  });

  it('a refused date writes nothing', async () => {
    const r = await applyHealthLine('health 2026-12-02 steps=5', { today: TODAY });
    expect(r).toMatchObject({ ok: false, date: undefined, kept: [] });
    expect(r?.refused[0]).toContain('ahead of today');
    expect(await db.dayLogs.count()).toBe(0);
  });

  it('files an older day and keeps the bad values out', async () => {
    const r = await applyHealthLine('health 2026-11-28 steps=900 resting=900 vo2=40', { today: TODAY });
    expect(r).toMatchObject({ ok: true, date: '2026-11-28', kept: ['steps 900'], ignored: ['vo2'] });
    expect(r?.refused).toHaveLength(1);
    expect(await trackerRepo.byName('Resting heart rate')).toBeUndefined();
    expect((await dayLogRepo.get('2026-11-28'))?.steps).toBe(900);
  });

  it('reads today from the profile when not given', async () => {
    const r = await applyHealthLine('health steps=5');
    expect(r?.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('healthDays', () => {
  it('lists days newest first, Health marked, his own numbers too', async () => {
    await applyHealthLine('health 2026-11-29 steps=8000 resting=59', { today: TODAY });
    await applyHealthLine(FULL, { today: TODAY });
    await dayLogRepo.update('2026-11-27', { weightKg: 73.1 });
    const days = await healthDays('2026-11-24', TODAY);
    expect(days.map((d) => d.date)).toEqual([TODAY, '2026-11-29', '2026-11-27']);
    expect(healthDayText(days[1]!)).toBe('steps 8,000 · resting heart rate 59 bpm');
    expect(healthDayText(days[2]!)).toBe('');
    expect(healthDayText(days[2]!, true)).toBe('weight 73.1 kg (his own)');
    expect(days[0]!.values.map((v) => v.key)).toEqual(['steps', 'sleep', 'weight', 'active', 'resting', 'workout', 'distance']);
  });
});
