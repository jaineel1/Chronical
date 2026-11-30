import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/data/db';
import { dayLogRepo, noteRepo, profileRepo } from '@/data/repo';
import { seedDemo } from '@/data/seed';
import { addDays, todayKey } from '@/lib/dates';
import { LOOK_CAP, runLook } from './look';

let today: string;

beforeEach(async () => {
  await seedDemo();
  today = todayKey();
});

const look = (input: Record<string, unknown>) => runLook({ date: today }, input);

describe('look', () => {
  it('day: one day in full, with routines, the letter and its quests', async () => {
    const text = await look({ what: 'day', date: 'yesterday' });
    expect(text).toContain(`(${addDays(today, -1)})`);
    expect(text).toContain('weight 72.4 kg');
    expect(text).toMatch(/Routines: done .*Gym/);
    expect(text).toContain("Quests that night's letter set: [ ] Two hours of deep work on the invoicing module");
    expect(text).toMatch(/Letter: /);
    expect(await look({ what: 'day', date: '2020-01-01' })).toContain('Nothing was logged that day.');
    await expect(look({ what: 'day', date: 'last friday' })).rejects.toThrow(/YYYY-MM-DD/);
  });

  it('days: one line a day, oldest first, at most 31', async () => {
    const text = await look({ what: 'days', from: addDays(today, -3), to: 'yesterday' });
    const lines = text.split('\n').slice(1);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/routines \d+ of \d+/);
    const long = await look({ what: 'days', from: addDays(today, -60), to: today });
    expect(long).toContain('only the last 31 days');
    await expect(look({ what: 'days', from: today, to: addDays(today, -2) })).rejects.toThrow(/comes after/);
  });

  it('person: who they are and their contacts', async () => {
    const text = await look({ what: 'person', name: 'aarav' });
    expect(text).toContain('# Aarav');
    expect(text).toContain('in touch every 5 days · wants to be closer');
    expect(text).toMatch(/Last contact: \d{4}-\d{2}-\d{2} \(4 days ago\)/);
    await expect(look({ what: 'person', name: 'Zed' })).rejects.toThrow(/No person called "Zed". There are: .*Aarav/);
  });

  it('goal: milestones with progress, and its routines', async () => {
    const text = await look({ what: 'goal', name: 'marathon' });
    expect(text).toContain('# Sub-4 marathon (Body, active)');
    expect(text).toMatch(/days left/);
    expect(text).toContain('- [ ] Long run 30 km 22 of 30 km');
    expect(text).toContain('Routines for it: Run, 8 km at 5:52');
  });

  it('routine: the last 30 days as marks and a count', async () => {
    const text = await look({ what: 'routine', name: 'journal' });
    expect(text).toContain('# One line in the journal');
    const marks = text.split('\n').find((l) => /^[ Dms+?-]{30}$/.test(l));
    expect(marks).toBeDefined();
    expect(marks!.endsWith('?')).toBe(true);
    expect(text).toMatch(/Done 22 of 22 due \(100%\)/);
  });

  it('search: notes, day logs, the mind web and people, newest first, top 20', async () => {
    await noteRepo.add(addDays(today, -2), 'life', 'Thinking about moving the gym to evenings.');
    const text = await look({ what: 'search', query: 'GYM' });
    expect(text).toMatch(/^# "GYM": \d+ hits/);
    expect(text).toContain('(life note): Thinking about moving the gym to evenings.');
    const hits = text.split('\n').filter((l) => l.startsWith('- '));
    expect(hits.length).toBeLessThanOrEqual(20);
    const dates = hits.map((h) => h.slice(2, 12));
    expect([...dates].sort().reverse()).toEqual(dates);
    expect(await look({ what: 'search', query: 'zzqx' })).toBe('Nothing written anywhere matches "zzqx".');
    await expect(look({ what: 'search', query: 'a' })).rejects.toThrow(/two letters/);
  });

  it('origin: the Origin Sheet', async () => {
    expect(await look({ what: 'origin' })).toContain('# Origin Sheet\n## Part 1');
  });

  it('is capped, and strips money when asked', async () => {
    await noteRepo.add(today, 'life', `Paid ₹45,000 rent. ${'Long day. '.repeat(900)}`);
    await dayLogRepo.update(today, { feltLine: 'Got paid $300 for the logo' });
    const plain = await look({ what: 'day' });
    expect(plain.length).toBeLessThanOrEqual(LOOK_CAP);
    expect(plain).toContain('$300');
    await profileRepo.updateSettings({ excludeMoney: true });
    const stripped = await look({ what: 'day' });
    expect(stripped).not.toContain('$300');
    expect(stripped).not.toContain('45,000');
    expect(await look({ what: 'search', query: 'logo' })).not.toContain('$300');
  });

  it('says what it can look at', async () => {
    await expect(look({ what: 'bank' })).rejects.toThrow(/day, days, person, goal, routine, area, search, origin/);
    await expect(look({ what: 'goal' })).rejects.toThrow(/Say which goal/);
    expect(await db.profile.count()).toBe(1);
  });

  it('goal and routine by the id the prompt shows', async () => {
    const goal = (await db.goals.toArray())[0]!;
    const routine = (await db.routines.toArray())[0]!;
    expect(await look({ what: 'goal', name: goal.id })).toContain(`# ${goal.title}`);
    expect(await look({ what: 'routine', name: routine.id })).toContain(routine.name);
  });
});
