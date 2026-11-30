import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/data/db';
import { dayLogRepo, profileRepo, resetAll } from '@/data/repo';
import { trackerRepo } from '@/data/trackerRepo';
import type { PartRun } from '@/features/console/partTypes';
import type { Raw } from '@/features/console/raw';
import { addDays } from '@/lib/dates';
import { trackersPart, valueOf } from './part';

const today = '2026-11-26';

function runner(date = today) {
  const kept: string[] = [];
  const problems: string[] = [];
  const run: PartRun = { date, now: new Date(`${date}T12:00:00`), keep: (t) => kept.push(t), problem: (t) => problems.push(t) };
  return { kept, problems, go: (input: Raw) => trackersPart.run!.log!(input, run) };
}

const look = (input: Raw) => trackersPart.looks!.tracker!(input, { date: today });
const context = () => trackersPart.context!({ date: today, now: new Date(`${today}T12:00:00`) });

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('log track', () => {
  it('does nothing without its field', async () => {
    const r = runner();
    await r.go({ notes: ['x'] });
    expect(r.kept).toEqual([]);
    expect(r.problems).toEqual([]);
  });

  it('starts a new tracker with the first reading, then reuses it by name', async () => {
    const r = runner();
    await r.go({ track: [{ name: 'Bench press', value: 70, unit: 'kg', note: '6 6 5' }] });
    expect(r.kept).toEqual(['Bench press 70 kg, 6 6 5 (new tracker)']);
    await r.go({ track: [{ name: 'bench', value: '72.5', date: 'yesterday' }] });
    expect(r.kept[1]).toBe(`Bench press 72.5 kg (Wed 25 Nov)`);
    const [t] = await trackerRepo.list();
    expect(await trackerRepo.list()).toHaveLength(1);
    expect((await trackerRepo.entries(t!.id)).map((e) => [e.date, e.value, e.note])).toEqual([
      ['2026-11-25', 72.5, undefined],
      [today, 70, '6 6 5'],
    ]);
    expect(r.problems).toEqual([]);
  });

  it('a name that only shares a word is a new tracker; an ambiguous one is asked about', async () => {
    await trackerRepo.ensure({ name: '5 km run' });
    await trackerRepo.ensure({ name: 'Bench press' });
    await trackerRepo.ensure({ name: 'Incline bench press' });
    const r = runner();
    await r.go({ track: [{ name: '10 km run', value: 55 }, { name: 'bench', value: 70 }] });
    expect(r.kept).toEqual(['10 km run 55 (new tracker)']);
    expect(r.problems).toEqual(['"bench" could be Bench press or Incline bench press; ask which, then use that exact name.']);
    const r2 = runner();
    await r2.go({ track: [{ name: 'Bench press', value: 70 }] });
    expect(r2.kept).toEqual(['Bench press 70']);
  });

  it('settings only change the tracker, and money with who paid goes in as a sum', async () => {
    const r = runner();
    await r.go({ track: [{ name: 'Agency income', value: '12,000', note: 'clinic site', sum: true, area: 'money', better: 'up', unit: 'Rs' }] });
    expect(r.kept).toEqual(['Agency income: totals per week', 'Agency income 12,000 Rs, clinic site (new tracker)']);
    const t = (await trackerRepo.byName('Agency income'))!;
    expect(t).toMatchObject({ sum: true, area: 'money', better: 'up', unit: 'Rs' });
    await r.go({ track: [{ name: 'Agency income', target: 50000, by: '2026-12-31' }] });
    expect(r.kept[2]).toBe('Agency income: target 50,000 Rs, by Thu 31 Dec');
    expect(await trackerRepo.get(t.id)).toMatchObject({ target: 50000, targetDate: '2026-12-31', targetFrom: today });
    await r.go({ track: [{ name: 'Agency income', target: 'none', by: 'none' }] });
    expect((await trackerRepo.get(t.id))?.target).toBeUndefined();
    expect(r.problems).toEqual([]);
  });

  it('replace changes the day’s last reading instead of adding one', async () => {
    const r = runner();
    await r.go({ track: [{ name: 'Waist', value: 74.2, unit: 'cm' }] });
    await r.go({ track: [{ name: 'Waist', value: 72.4, replace: true }] });
    expect(r.kept[1]).toBe('Waist 74.2 -> 72.4 cm');
    const t = (await trackerRepo.byName('Waist'))!;
    expect((await trackerRepo.entries(t.id)).map((e) => e.value)).toEqual([72.4]);
    // Nothing to replace on a new day: it adds.
    await r.go({ track: [{ name: 'Waist', value: 72, replace: true, date: '2026-11-20' }] });
    expect((await trackerRepo.entries(t.id)).map((e) => e.value)).toEqual([72, 72.4]);
  });

  it('a built-in number gets a target and reads the day log, and never takes a reading', async () => {
    for (const [i, kg] of [76, 75.8, 75.5, 75.6, 75.2, 75].entries()) await dayLogRepo.update(addDays(today, -i * 5), { weightKg: kg });
    const r = runner();
    await r.go({ track: [{ name: 'Weight', target: 68, by: '2027-03-01' }] });
    expect(r.problems).toEqual([]);
    expect(r.kept).toEqual(['Weight: target 68 kg, by Mon 1 Mar']);
    const t = (await trackerRepo.byName('Weight'))!;
    expect(t).toMatchObject({ source: 'weightKg', unit: 'kg', target: 68 });
    expect(await db.trackerEntries.count()).toBe(0);
    await r.go({ track: [{ name: 'weight', value: 74 }] });
    expect(r.problems).toEqual(["Weight is one of the day's numbers: log it with numbers weightKg; track keeps only its target and date."]);
    expect(await db.trackerEntries.count()).toBe(0);
    expect((await dayLogRepo.get(today))?.weightKg).toBe(76);
    expect(await trackerRepo.list()).toHaveLength(1);
    const text = await look({ name: 'Weight' });
    expect(text).toMatch(/read from the day log \(weightKg\)/);
    expect(text).toMatch(/Last: 76 kg today/);
    expect(text).toMatch(/Pace: target 68 kg by Mon 1 Mar/);
  });

  it('refuses bad values, dates and settings with a reason', async () => {
    const r = runner();
    await r.go({
      track: [
        { name: 'A', value: 'lots' },
        { name: 'B', value: 2e9 },
        { name: 'C', value: 1, date: 'tomorrow' },
        { name: 'D', value: 1, date: 'someday' },
        { value: 3 },
        { name: 'E' },
        { name: 'F', value: 5, better: 'sideways', area: 'space', by: '2026-11-01' },
      ],
    });
    expect(r.kept).toEqual(['F 5 (new tracker)']);
    expect(r.problems).toHaveLength(9);
    expect(r.problems.join(' ')).toMatch(/lots was not kept/);
    expect(r.problems.join(' ')).toMatch(/a day ahead/);
    expect(r.problems.join(' ')).toMatch(/which has passed/);
    expect((await trackerRepo.list()).map((t) => t.name)).toEqual(['F']);
    await runner().go({ track: 'Bench 70' });
    const many = runner();
    await many.go({ track: Array.from({ length: 14 }, (_, i) => ({ name: `T${i}`, value: i })) });
    expect(many.kept).toHaveLength(12);
    expect(many.problems).toEqual(['Only 12 track items a call; the last 2 were skipped.']);
  });

  it('reads thousands, not decimals', () => {
    expect(valueOf('12,000')).toBe(12000);
    expect(valueOf('1,20,000')).toBe(120000);
    expect(valueOf('72,5')).toBe(72.5);
    expect(valueOf(undefined)).toBeUndefined();
    expect(valueOf(Infinity)).toBeNull();
    expect(valueOf(true)).toBeNull();
  });
});

describe('look tracker and the context block', () => {
  it('says nothing with no trackers', async () => {
    expect(await context()).toBeUndefined();
    expect(await look({})).toMatch(/No trackers yet/);
    await expect(look({ name: 'Bench' })).rejects.toThrow(/No tracker called "Bench"/);
  });

  it('lists every tracker, most recently updated first, and one tracker in full', async () => {
    const r = runner();
    for (let i = 0; i < 6; i++) await runner(addDays(today, -20 + i * 4)).go({ track: [{ name: 'Bench press', value: 60 + i * 2.5, unit: 'kg', better: 'up', note: '8 8 7' }] });
    // "Most recently updated" is read from timestamps: let the clock move on before the later write.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await r.go({ track: [{ name: 'Mock test score', value: 71, unit: '%', better: 'up', target: 85, by: '2027-01-10' }] });
    const block = (await context())!;
    expect(block.split('\n')[0]).toBe('## Trackers');
    expect(block.indexOf('Mock test score')).toBeLessThan(block.indexOf('Bench press'));
    expect(block).toMatch(/- Bench press: 72.5 kg today \(8 8 7\); \+12.5 in 20 days \(from 60\); best 72.5/);
    expect(block).toMatch(/Mock test score: 71% today; target 85% by Sun 10 Jan, in 45 days: needs \+2.18 a week; too few readings/);
    expect(block.length).toBeLessThan(1200);
    const list = await look({});
    expect(list).toMatch(/^Trackers \(2\)/);
    const one = await look({ name: 'bench press' });
    expect(one).toMatch(/^Bench press: unit kg, higher is better/);
    expect(one).toMatch(/Readings, newest first \(6 of 6\):\n- Thu 26 Nov: 72.5 \(8 8 7\)/);
    expect(one).toMatch(/Weekly averages, 12 weeks/);
  });

  it('says when a lift stalls, and leaves money out when the game does', async () => {
    for (const [i, v] of [60, 65, 65, 64, 65].entries()) await runner(addDays(today, -16 + i * 4)).go({ track: [{ name: 'Squat', value: v, better: 'up' }] });
    await runner().go({ track: [{ name: 'Agency income', value: 9000, area: 'money', sum: true }] });
    expect(await context()).toMatch(/Squat: .*no gain in 3 sessions/);
    expect(await context()).toMatch(/Agency income: 9,000 this month/);
    await profileRepo.updateSettings({ excludeMoney: true });
    expect(await context()).not.toMatch(/Agency/);
    expect(await look({})).not.toMatch(/Agency/);
    await expect(look({ name: 'Agency income' })).rejects.toThrow(/about money/);
  });

  it('keeps the context under 12 lines of trackers', async () => {
    await runner().go({ track: Array.from({ length: 12 }, (_, i) => ({ name: `Thing ${i}`, value: i })) });
    await runner().go({ track: [{ name: 'Thing 12', value: 1 }, { name: 'Thing 13', value: 1 }] });
    const block = (await context())!;
    expect(block.split('\n').filter((l) => l.startsWith('- Thing'))).toHaveLength(12);
    expect(block).toMatch(/- and 2 more: look tracker for the list\./);
  });
});

describe('through the real log tool', () => {
  it('keeps the reading on the Trackers shelf and stays inside the schema budget', async () => {
    const { runLog, voiceTools } = await import('@/features/console/commands');
    const { makeHost } = await import('@/features/console/testHost');
    const h = makeHost();
    const r = await runLog(h.host, { track: [{ name: 'Bench press', value: 70, note: '6 6 5', unit: 'kg' }] });
    expect(r.kept).toEqual(['Bench press 70 kg, 6 6 5 (new tracker)']);
    expect(h.kept.at(-1)).toMatchObject({ label: 'Trackers', path: '/trackers' });
    const log = voiceTools(h.host).find((t) => t.name === 'log')!;
    expect(JSON.stringify((log.inputSchema as { properties: Raw }).properties.track).length).toBeLessThan(100);
  });
});
