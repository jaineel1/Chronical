import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/data/db';
import { datedRepo } from '@/data/datedRepo';
import { dayLogRepo, profileRepo, resetAll } from '@/data/repo';
import type { PartRun } from '@/features/console/partTypes';
import type { Raw } from '@/features/console/raw';
import { upcomingPart } from './part';

const TODAY = '2026-11-25'; // a Wednesday

function runner() {
  const kept: string[] = [];
  const problems: string[] = [];
  const run: PartRun = { date: TODAY, now: new Date(`${TODAY}T12:00:00`), keep: (t) => kept.push(t), problem: (t) => problems.push(t) };
  return { kept, problems, run };
}

async function plan(input: Raw) {
  const r = runner();
  await upcomingPart.run!.plan!(input, r.run);
  return r;
}

const look = (input: Raw) => upcomingPart.looks!.horizon!(input, { date: TODAY });

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('plan dates', () => {
  it('adds a dated item with every field', async () => {
    const r = await plan({ dates: [{ text: 'OS mid-sem', date: '2026-12-07', time: '9:30', kind: 'Exam', hours: 18, person: 'Prof Rao', area: 'learning' }] });
    expect(r.kept).toEqual(['OS mid-sem, Mon 7 Dec 09:30']);
    expect(r.problems).toEqual([]);
    const [item] = await datedRepo.list();
    expect(item).toMatchObject({ text: 'OS mid-sem', date: '2026-12-07', time: '09:30', kind: 'exam', hoursLeft: 18, person: 'Prof Rao', area: 'learning' });
  });

  it('reads today and tomorrow, and allows a past date', async () => {
    await plan({ dates: [{ text: 'Rent', date: 'tomorrow', kind: 'bill' }, { text: 'References', date: '2026-11-20' }] });
    expect((await datedRepo.list()).map((i) => `${i.text} ${i.date} ${i.kind}`)).toEqual(['References 2026-11-20 other', 'Rent 2026-11-26 bill']);
  });

  it('changes an open item named by its text instead of adding a twin', async () => {
    await datedRepo.add({ text: 'Booking page for the dental clinic', date: '2026-11-28', hoursLeft: 6, kind: 'deadline' });
    const r = await plan({ dates: [{ text: 'booking page', date: '2026-11-30', hours: 4 }] });
    expect(r.kept).toEqual(['Booking page for the dental clinic, moved to Mon 30 Nov, 4 h left']);
    const rows = await datedRepo.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ date: '2026-11-30', hoursLeft: 4 });
  });

  it('clears a time with none, and says when nothing changes', async () => {
    await datedRepo.add({ text: 'Call with Rajan', date: '2026-11-27', time: '10:00' });
    expect((await plan({ dates: [{ text: 'Call with Rajan', time: 'none' }] })).kept).toEqual(['Call with Rajan, moved to Fri 27 Nov']);
    expect((await datedRepo.list())[0]?.time).toBeUndefined();
    const r = await plan({ dates: [{ text: 'Call with Rajan', date: '2026-11-27' }] });
    expect(r.kept).toEqual([]);
    expect(r.problems[0]).toMatch(/already filed for Fri 27 Nov/);
  });

  it('does not change an item that only shares a word', async () => {
    await datedRepo.add({ text: 'Phone bill', date: '2026-11-28', kind: 'bill' });
    await plan({ dates: [{ text: 'Phone call with Rajan', date: '2026-11-29' }] });
    expect((await datedRepo.list()).map((i) => i.text)).toEqual(['Phone bill', 'Phone call with Rajan']);
  });

  it('reports an ambiguous name and writes nothing', async () => {
    await datedRepo.add({ text: 'Client call Monday', date: '2026-11-30' });
    await datedRepo.add({ text: 'Client call Friday', date: '2026-11-27' });
    const r = await plan({ dates: [{ text: 'client call', date: '2026-12-01' }] });
    expect(r.kept).toEqual([]);
    expect(r.problems[0]).toMatch(/could be "Client call Friday" or "Client call Monday"/);
    expect((await datedRepo.list()).map((i) => i.date)).toEqual(['2026-11-27', '2026-11-30']);
  });

  it('refuses a bad date, time or size, and an entry with no date or text', async () => {
    const r = await plan({
      dates: [
        { text: 'A', date: 'soon' },
        { text: 'B', date: '2026-02-30' },
        { text: 'C', date: 'today', time: '25:00' },
        { text: 'D', date: 'today', time: '9am' },
        { text: 'E', date: 'today', hours: 900 },
        { text: 'F' },
        { date: 'today' },
      ],
    });
    expect(r.kept).toEqual([]);
    expect(r.problems).toHaveLength(7);
    expect(r.problems[0]).toMatch(/"soon" is not a day/);
    expect(r.problems[2]).toMatch(/not HH:MM/);
    expect(r.problems[4]).toMatch(/0 to 500/);
    expect(r.problems[5]).toMatch(/needs a date/);
    expect(await datedRepo.list()).toHaveLength(0);
  });

  it('caps a call at 20 entries', async () => {
    const r = await plan({ dates: Array.from({ length: 22 }, (_, i) => ({ text: `Item ${i + 1}`, date: 'today' })) });
    expect(r.kept).toHaveLength(20);
    expect(r.problems).toEqual(['Only the first 20 dated entries were read; send the other 2 in another call.']);
  });

  it('does nothing when none of its fields is given', async () => {
    const r = await plan({ date: 'today', blocks: [] });
    expect(r.kept).toEqual([]);
    expect(r.problems).toEqual([]);
  });
});

describe('plan datesDone and datesDropped', () => {
  it('ticks and drops by name', async () => {
    await datedRepo.add({ text: 'Phone bill', date: '2026-11-28', kind: 'bill' });
    await datedRepo.add({ text: 'Design meetup', date: '2026-11-30', kind: 'event' });
    const r = await plan({ datesDone: ['the phone bill'], datesDropped: ['meetup'] });
    expect(r.kept).toEqual(['Phone bill, done', 'Design meetup, dropped']);
    const rows = await datedRepo.list();
    expect(rows.find((i) => i.text === 'Phone bill')?.doneAt).toBeTruthy();
    expect(rows.find((i) => i.text === 'Design meetup')?.droppedAt).toBeTruthy();
  });

  it('says when a name is already closed, unknown or ambiguous', async () => {
    const paid = await datedRepo.add({ text: 'Phone bill', date: '2026-11-28' });
    await datedRepo.setDone(paid.id, true);
    await datedRepo.add({ text: 'Client call Monday', date: '2026-11-30' });
    await datedRepo.add({ text: 'Client call Friday', date: '2026-11-27' });
    const r = await plan({ datesDone: ['Phone bill', 'Gym fees'], datesDropped: ['client call'] });
    expect(r.kept).toEqual([]);
    expect(r.problems).toEqual(['"Phone bill" is already done.', 'Nothing open is called "Gym fees".', '"client call" could be "Client call Friday" or "Client call Monday"; ask which.']);
  });
});

describe('look horizon', () => {
  beforeEach(async () => {
    await datedRepo.add({ text: 'Send references', date: '2026-11-23', kind: 'follow-up', person: 'Cafe' });
    await datedRepo.add({ text: 'Call with the clinic', date: '2026-11-26', time: '10:00', kind: 'event' });
    await datedRepo.add({ text: 'Booking page', date: '2026-11-29', hoursLeft: 6, kind: 'deadline' });
    await datedRepo.add({ text: 'OS mid-sem', date: '2026-12-07', time: '09:30', hoursLeft: 18, kind: 'exam' });
    await datedRepo.add({ text: 'Far away', date: '2027-02-01' });
    const done = await datedRepo.add({ text: 'Paid rent', date: '2026-11-27', kind: 'bill' });
    await datedRepo.setDone(done.id, true);
    await dayLogRepo.update('2026-11-27', { quests: [{ id: 'q1', text: 'Call home', done: false, by: 'talk' }] });
  });

  it('shows late items, then weeks with their hours and promises', async () => {
    const text = await look({ what: 'horizon' });
    expect(text).toBe(
      [
        'Coming up, Wed 25 Nov to Wed 16 Dec:',
        '',
        'Late',
        '- Mon 23 Nov (2 days late), follow-up: Send references, with Cafe',
        '',
        'This week',
        '- Thu 26 Nov 10:00, event: Call with the clinic',
        '- Fri 27 Nov, promised: Call home',
        '- Sun 29 Nov, deadline: Booking page, 6 h left',
        'Hours of work this week: 6 h',
        '',
        'Week of 7 Dec',
        '- Mon 7 Dec 09:30, exam: OS mid-sem, 18 h left',
        'Hours of work this week: 18 h',
      ].join('\n'),
    );
  });

  it('reads a range, with done and dropped on "all", and caps it at 120 days', async () => {
    const all = await look({ what: 'horizon', from: '2026-11-26', to: '2026-11-28', query: 'all' });
    expect(all).toContain('- Fri 27 Nov, bill: Paid rent, done');
    expect(all).not.toContain('Late');
    expect(await look({ what: 'horizon', from: '2026-11-26', to: '2026-11-28' })).not.toContain('Paid rent');
    const long = await look({ what: 'horizon', from: '2026-11-25', to: '2027-12-31' });
    expect(long).toContain('Cut at 120 days');
    expect(long).toContain('Far away');
    await expect(look({ what: 'horizon', from: 'someday' })).rejects.toThrow(/not a day/);
    await expect(look({ what: 'horizon', from: '2026-12-10', to: '2026-12-01' })).rejects.toThrow(/before/);
  });
});

describe('context', () => {
  it('is undefined with nothing open', async () => {
    expect(await upcomingPart.context!({ date: TODAY, now: new Date() })).toBeUndefined();
  });

  it('caps late items at 5 and the next 21 days at 12 lines, then gives the load', async () => {
    for (let i = 1; i <= 7; i++) await datedRepo.add({ text: `Late ${i}`, date: '2026-11-20', hoursLeft: 1 });
    for (let i = 1; i <= 15; i++) await datedRepo.add({ text: `Ahead ${i}`, date: '2026-11-28', hoursLeft: 2 });
    await datedRepo.add({ text: 'Later', date: '2026-12-05', hoursLeft: 10 });
    const md = (await upcomingPart.context!({ date: TODAY, now: new Date() }))!;
    expect(md.startsWith('## Coming up\nLate:')).toBe(true);
    expect(md.match(/^- .*Late \d/gm)).toHaveLength(5);
    expect(md).toContain('and 2 more late');
    expect(md.match(/^- .*Ahead \d|^- .*: Later/gm)).toHaveLength(12);
    expect(md).toContain('and 4 more');
    expect(md).toContain('Work due (late included): 37 h in the next 7 days, 47 h in the next 14.');
    expect(md.length).toBeLessThan(1600);
  });

  it('leaves amounts out when the profile keeps money out', async () => {
    await datedRepo.add({ text: 'Phone bill ₹799', date: '2026-11-28', kind: 'bill' });
    const p = (await profileRepo.get())!;
    await db.profile.put({ ...p, settings: { ...p.settings, excludeMoney: true } });
    const md = (await upcomingPart.context!({ date: TODAY, now: new Date() }))!;
    expect(md).toContain('Phone bill [amount]');
    expect(md).not.toContain('799');
  });
});

describe('samePerson', () => {
  it('matches whole words of the shorter name', async () => {
    const { samePerson } = await import('./queries');
    expect(samePerson('Rajan', 'Rajan Desai')).toBe(true);
    expect(samePerson('rajan desai', 'Rajan Desai')).toBe(true);
    expect(samePerson('Raj', 'Rajan Desai')).toBe(false);
    expect(samePerson('', 'Rajan')).toBe(false);
  });
});
