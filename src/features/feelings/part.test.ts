import { beforeEach, describe, expect, it } from 'vitest';
import { checkinRepo } from '@/data/checkinRepo';
import { db } from '@/data/db';
import { profileRepo, resetAll } from '@/data/repo';
import type { PartRun } from '@/features/console/partTypes';
import type { Raw } from '@/features/console/raw';
import { addDays } from '@/lib/dates';
import { CONTEXT_MAX, FEELINGS_RULES, FEELINGS_SPACE_RULES, feelingsPart } from './part';

const today = '2026-11-29';
const noon = new Date(`${today}T12:00:00`);

function runner(now = noon) {
  const kept: string[] = [];
  const problems: string[] = [];
  const run: PartRun = { date: today, now, keep: (t) => kept.push(t), problem: (t) => problems.push(t) };
  return { kept, problems, go: (input: Raw) => feelingsPart.run!.log!(input, run) };
}
const look = (input: Raw) => feelingsPart.looks!.feelings!(input, { date: today });
const context = () => feelingsPart.context!({ date: today, now: noon });
const at = (day: string, hour: number) => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00`).toISOString();

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('log checkin', () => {
  it('does nothing without its field', async () => {
    const r = runner();
    await r.go({ notes: ['x'] });
    expect([r.kept, r.problems]).toEqual([[], []]);
    expect(await db.checkins.count()).toBe(0);
  });

  it('keeps a good check-in as Claude, with his feelings tidied', async () => {
    const r = runner();
    await r.go({ checkin: { mood: 2, energy: '2', feelings: ['Tired', ' anxious ', 'tired'], note: '  Client went   quiet. ' } });
    expect(r.problems).toEqual([]);
    expect(r.kept).toEqual(['Low, tired, anxious']);
    const [c] = await checkinRepo.forDay(today);
    expect(c).toMatchObject({ date: today, mood: 2, energy: 2, feelings: ['tired', 'anxious'], note: 'Client went quiet.', by: 'claude', at: noon.toISOString() });
  });

  it('takes the step words and feelings said as one line', async () => {
    const r = runner();
    await r.go({ checkin: { mood: 'very good', feelings: 'calm, proud and light' } });
    expect((await checkinRepo.forDay(today))[0]).toMatchObject({ mood: 5, feelings: ['calm', 'proud', 'light'] });
  });

  it('keeps nothing for a missing or bad mood, and says why', async () => {
    for (const checkin of [{ feelings: ['sad'] }, { mood: 7 }, { mood: 3.5 }, { mood: 'meh' }, 'sad']) {
      const r = runner();
      await r.go({ checkin });
      expect(r.kept).toEqual([]);
      expect(r.problems).toHaveLength(1);
    }
    expect(await db.checkins.count()).toBe(0);
    const r = runner();
    await r.go({ checkin: { mood: 9 } });
    expect(r.problems[0]).toContain('1 (very low) to 5 (very good)');
  });

  it('leaves out a bad energy but keeps the check-in, and caps the feelings at six', async () => {
    const r = runner();
    await r.go({ checkin: { mood: 3, energy: 11, feelings: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] } });
    expect(r.problems).toEqual(['Energy is 1 to 5; 11 was left out of the check-in.', 'A check-in keeps at most 6 feelings; the first 6 were kept.']);
    const [c] = await checkinRepo.forDay(today);
    expect(c!.energy).toBeUndefined();
    expect(c!.feelings).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });

  it('does not keep the same check-in twice when it is sent again', async () => {
    await runner().go({ checkin: { mood: 3, feelings: ['flat'] } });
    const r = runner(new Date(noon.getTime() + 5 * 60_000));
    await r.go({ checkin: { mood: 3, feelings: ['flat'] } });
    expect(r.kept[0]).toMatch(/^Already kept/);
    expect(await db.checkins.count()).toBe(1);
    await runner(new Date(noon.getTime() + 60 * 60_000)).go({ checkin: { mood: 3, feelings: ['flat'] } });
    expect(await db.checkins.count()).toBe(2);
  });

  it('changes nothing else: no points, no quests, no day log', async () => {
    const before = { stats: await db.subStatState.toArray(), pillars: await db.pillarState.toArray(), logs: await db.dayLogs.count() };
    await runner().go({ checkin: { mood: 1 } });
    expect({ stats: await db.subStatState.toArray(), pillars: await db.pillarState.toArray(), logs: await db.dayLogs.count() }).toEqual(before);
  });
});

describe('look feelings', () => {
  beforeEach(async () => {
    await checkinRepo.add({ date: addDays(today, -20), mood: 1, at: at(addDays(today, -20), 20) });
    await checkinRepo.add({ date: addDays(today, -9), mood: 2, feelings: ['anxious'], note: 'Invoice of ₹40,000 late.', by: 'claude', at: at(addDays(today, -9), 21) });
    await checkinRepo.add({ date: today, mood: 4, energy: 3, feelings: ['calm'], by: 'you', at: at(today, 9) });
  });

  it('reads the last 14 days by default, each in a line, with the averages', async () => {
    const text = await look({ what: 'feelings' });
    expect(text).toContain('2 on 2 days');
    expect(text).toContain('- Sun 29 Nov 09:00: 4 Good; energy 3; calm (tapped by him)');
    expect(text).toContain('"Invoice of ₹40,000 late."');
    expect(text).toContain('Mood averaged 3 over those days; energy 3.');
    expect(text).toContain('Last 7 days 4 (1 days), the 7 before 2 (1 days).');
    expect(text).not.toContain(' 1 Very low');
  });

  it('reads a range, and leaves money out when he asked', async () => {
    await profileRepo.updateSettings({ excludeMoney: true });
    const text = await look({ what: 'feelings', from: addDays(today, -30), to: addDays(today, -1) });
    expect(text).toContain('Very low');
    expect(text).not.toContain('₹');
    expect(text).not.toContain('Invoice');
  });

  it('says plainly when a range is wrong or empty', async () => {
    await expect(look({ what: 'feelings', from: 'soon' })).rejects.toThrow(/YYYY-MM-DD/);
    await expect(look({ what: 'feelings', from: today, to: addDays(today, -2) })).rejects.toThrow(/after/);
    expect(await look({ what: 'feelings', from: '2026-01-01', to: '2026-01-05' })).toMatch(/none\.$/);
  });
});

describe('the prompt', () => {
  it('has no block before the first check-in', async () => {
    expect(await context()).toBeUndefined();
  });

  it('gives the last check-in, the week against the one before, in under 700 characters', async () => {
    await checkinRepo.add({ date: addDays(today, -8), mood: 2, at: at(addDays(today, -8), 20) });
    await checkinRepo.add({ date: today, mood: 4, feelings: ['focused'], note: 'Two clean hours on the invoicing module, then a walk with Asha around the lake.', at: at(today, 15) });
    const text = (await context())!;
    expect(text.startsWith('## How he has been\n')).toBe(true);
    expect(text).toContain('Last check-in today 15:00: Good (4 of 5), focused. "Two clean hours');
    expect(text).toContain('Last 7 days averaged 4 (1 day), the 7 before 2 (1 day).');
    expect(text).not.toContain('No check-in for');
    expect(text.length).toBeLessThanOrEqual(CONTEXT_MAX);
  });

  it('says how long it has been quiet after more than 3 days, and keeps money out', async () => {
    await profileRepo.updateSettings({ excludeMoney: true });
    await checkinRepo.add({ date: addDays(today, -5), mood: 3, note: 'Paid ₹12,000 rent.', at: at(addDays(today, -5), 20) });
    const text = (await context())!;
    expect(text).toContain('No check-in for 5 days.');
    expect(text).not.toContain('₹');
  });

  it('keeps the standing and space rules as written, inside their budgets', () => {
    expect(feelingsPart.rules!.body).toBe(FEELINGS_RULES);
    expect(FEELINGS_RULES.length).toBeLessThanOrEqual(900);
    expect(FEELINGS_RULES).toContain('Tele-MANAS on 14416 (free, 24 hours) or 112');
    expect(FEELINGS_RULES).toContain('never agree that things are hopeless');
    expect(FEELINGS_SPACE_RULES.length).toBeLessThanOrEqual(900);
    expect(feelingsPart.space).toMatchObject({ path: '/feelings', label: 'the Feelings screen', pace: 'steady' });
    expect(feelingsPart.toolNotes!.length).toBeLessThanOrEqual(500);
    expect(JSON.stringify(feelingsPart.fields!.log).length).toBeLessThanOrEqual(450);
    for (const words of [FEELINGS_RULES, FEELINGS_SPACE_RULES, feelingsPart.toolNotes!]) expect(words).not.toMatch(/journey|wellness|!/i);
  });

  it('notes what is open on the Feelings screen', async () => {
    const note = feelingsPart.space!.note!;
    expect(await note('/feelings', { date: today, now: noon })).toBe('He has not checked in today.');
    await checkinRepo.add({ date: today, mood: 3, feelings: ['tired'], at: at(today, 9) });
    await checkinRepo.add({ date: today, mood: 4, at: at(today, 11) });
    expect(await note('/feelings', { date: today, now: noon })).toBe('Today he has checked in 2 times; the last at 11:00: Good.');
  });
});
