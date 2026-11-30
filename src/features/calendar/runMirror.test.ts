import { beforeEach, describe, expect, it } from 'vitest';
import { calendarLinkRepo } from '@/data/calendarLinkRepo';
import { datedRepo } from '@/data/datedRepo';
import { dayLogRepo, profileRepo, resetAll } from '@/data/repo';
import type { PlanBlock } from '@/data/types';
import { FakeCalendar, MAIN } from './fakeMcp';
import { chooseCalendar, removeFuture, runPass } from './runMirror';

// Sun 29 Nov 2026, 08:00 local.
const NOW = new Date(2026, 10, 29, 8, 0, 0);
const TODAY = '2026-11-29';

async function setup(cal: Record<string, unknown> = {}) {
  await profileRepo.ensure('Test');
  await profileRepo.updateSettings({ calendar: { on: true, calendarId: MAIN, calendarName: MAIN, what: { dated: false, routines: false }, ...cal } });
}

async function plan(blocks: PlanBlock[], date = TODAY) {
  await dayLogRepo.ensure(date);
  await dayLogRepo.update(date, { plan: blocks });
}

const B1: PlanBlock = { id: 'b1', start: '09:00', end: '11:00', text: 'Deep work: invoicing' };
const B2: PlanBlock = { id: 'b2', start: '18:00', end: '19:00', text: 'Call Rajan' };

beforeEach(async () => {
  await resetAll();
});

describe('a pass', () => {
  it('sends the plan as marked events with a popup alert, reading each day before creating on it', async () => {
    await setup();
    await plan([B1, B2]);
    const fake = new FakeCalendar();
    const r = await runPass(fake, NOW);
    expect(r).toMatchObject({ created: 2, updated: 0, deleted: 0 });
    expect(r.error).toBeUndefined();
    expect(fake.calls.map((c) => c.tool)).toEqual(['list_events', 'create_event', 'create_event']);
    expect(fake.calls[0]!.input).toMatchObject({ calendarId: MAIN, startTime: '2026-11-29T00:00:00', endTime: '2026-11-30T00:00:00', fullText: 'chronicle:' });
    const create = fake.calls[1]!.input;
    expect(create).toMatchObject({ summary: 'Deep work: invoicing', startTime: '2026-11-29T09:00:00', endTime: '2026-11-29T11:00:00', notificationLevel: 'NONE', overrideReminders: [{ method: 'popup', minutes: 10 }] });
    expect(create.timeZone).toBeUndefined();
    expect(String(create.description).split('\n').at(-1)).toBe('chronicle:plan:2026-11-29:b1');
    const links = await calendarLinkRepo.all();
    expect(links.map((l) => [l.key, l.eventId, l.unsure])).toEqual(
      expect.arrayContaining([
        ['plan:2026-11-29:b1', 'ev1', undefined],
        ['plan:2026-11-29:b2', 'ev2', undefined],
      ]),
    );
    // Nothing changed: no call at all.
    fake.calls = [];
    expect(await runPass(fake, NOW)).toMatchObject({ created: 0, updated: 0, deleted: 0, calls: 0 });
  });

  it('updates one event when a block changes, deletes when one goes or is done ahead of time, never twice', async () => {
    await setup();
    await plan([B1, B2]);
    const fake = new FakeCalendar();
    await runPass(fake, NOW);
    await plan([{ ...B1, start: '09:30' }, B2]);
    fake.calls = [];
    expect(await runPass(fake, NOW)).toMatchObject({ updated: 1, created: 0 });
    expect(fake.calls.map((c) => c.tool)).toEqual(['update_event']);
    expect(fake.calls[0]!.input).toMatchObject({ eventId: 'ev1', startTime: '2026-11-29T09:30:00', notificationLevel: 'NONE' });
    expect(fake.mine()).toHaveLength(2);

    await plan([{ ...B1, start: '09:30' }, { ...B2, done: true }]);
    expect(await runPass(fake, NOW)).toMatchObject({ deleted: 1 });
    expect(fake.mine().map((e) => e.summary)).toEqual(['Deep work: invoicing']);
    await plan([]);
    // B1 has not started at 08:00, so it goes too.
    expect(await runPass(fake, NOW)).toMatchObject({ deleted: 1 });
    expect(fake.mine()).toEqual([]);
    expect(await calendarLinkRepo.all()).toEqual([]);
  });

  it('leaves a done thing whose time has passed where it is', async () => {
    await setup();
    await plan([{ id: 'run', start: '06:00', end: '07:00', text: 'Run' }]);
    const fake = new FakeCalendar();
    await runPass(fake, NOW);
    await plan([{ id: 'run', start: '06:00', end: '07:00', text: 'Run', done: true }]);
    fake.calls = [];
    expect(await runPass(fake, NOW)).toMatchObject({ deleted: 0, updated: 0, calls: 0 });
    expect(fake.mine()).toHaveLength(1);
  });

  it('puts a block after midnight on the next calendar date', async () => {
    await setup();
    await plan([{ id: 'late', start: '23:30', end: '01:00', text: 'Night read' }, { id: 'small', start: '01:00', end: '02:00', text: 'Small hours' }]);
    const fake = new FakeCalendar();
    await runPass(fake, NOW);
    const creates = fake.calls.filter((c) => c.tool === 'create_event').map((c) => [c.input.startTime, c.input.endTime]);
    expect(creates).toEqual([
      ['2026-11-29T23:30:00', '2026-11-30T01:00:00'],
      ['2026-11-30T01:00:00', '2026-11-30T02:00:00'],
    ]);
    const lists = fake.calls.filter((c) => c.tool === 'list_events').map((c) => c.input.startTime);
    expect(lists).toEqual(['2026-11-29T00:00:00', '2026-11-30T00:00:00']);
  });

  it('sends untimed dates as all-day events with no reminder of its own', async () => {
    await setup({ what: { plan: false, dated: true, routines: false } });
    await datedRepo.add({ text: 'Rent', date: '2026-12-01', kind: 'bill' });
    const fake = new FakeCalendar();
    await runPass(fake, NOW);
    const c = fake.calls.find((x) => x.tool === 'create_event')!.input;
    expect(c).toMatchObject({ allDay: true, startTime: '2026-12-01T00:00:00', endTime: '2026-12-02T00:00:00' });
    expect(c.overrideReminders).toBeUndefined();
  });

  it('adopts an event another device made instead of making a second one', async () => {
    await setup();
    await plan([B1]);
    const other = new FakeCalendar();
    await runPass(other, NOW);
    // This device has not heard of the link yet (the sync lags).
    await calendarLinkRepo.remove((await calendarLinkRepo.all())[0]!.id);
    other.calls = [];
    const r = await runPass(other, NOW);
    expect(r).toMatchObject({ created: 0, adopted: 1, updated: 0 });
    expect(other.mine()).toHaveLength(1);
    expect((await calendarLinkRepo.byKey('plan:2026-11-29:b1'))?.eventId).toBe('ev1');
  });

  it('deletes the newer of two events with one marker', async () => {
    await setup();
    await plan([B1]);
    const fake = new FakeCalendar();
    await runPass(fake, NOW);
    // A twin, made later (a write whose answer was lost on another device).
    const twin = { ...fake.events.get('ev1')!, id: 'ev9', created: '2026-11-28T00:00:00.000Z' };
    const first = fake.events.get('ev1')!;
    first.created = '2026-11-27T00:00:00.000Z';
    fake.events.set('ev9', twin);
    await calendarLinkRepo.put({ key: 'plan:2026-11-29:b1', date: TODAY, sent: 'x', unsure: true });
    fake.calls = [];
    const r = await runPass(fake, NOW);
    expect(r.deleted).toBe(1);
    expect(fake.calls.find((c) => c.tool === 'delete_event')?.input.eventId).toBe('ev9');
    expect(fake.mine().map((e) => e.id)).toEqual(['ev1']);
  });

  it('keeps a write whose answer was lost unsure, and settles it from the calendar without writing twice', async () => {
    await setup();
    await plan([B1]);
    const fake = new FakeCalendar();
    fake.loseNext = 'server_unavailable';
    const r = await runPass(fake, NOW);
    expect(r).toMatchObject({ error: 'server_unavailable', created: 0 });
    expect(fake.mine()).toHaveLength(1);
    expect((await calendarLinkRepo.byKey('plan:2026-11-29:b1'))?.unsure).toBe(true);
    fake.calls = [];
    const again = await runPass(fake, NOW);
    expect(again).toMatchObject({ created: 0, adopted: 1 });
    expect(again.error).toBeUndefined();
    expect(fake.calls.map((c) => c.tool)).toEqual(['list_events']);
    expect(fake.mine()).toHaveLength(1);
    const l = await calendarLinkRepo.byKey('plan:2026-11-29:b1');
    expect([l?.eventId, l?.unsure]).toEqual(['ev1', undefined]);
  });

  it('creates again when an unsure create never arrived', async () => {
    await setup();
    await plan([B1]);
    const fake = new FakeCalendar();
    await calendarLinkRepo.put({ key: 'plan:2026-11-29:b1', date: TODAY, sent: '', unsure: true, calendarId: MAIN });
    const r = await runPass(fake, NOW);
    expect(r.created).toBe(1);
    expect(fake.calls.map((c) => c.tool)).toEqual(['list_events', 'create_event']);
  });

  it('undoes the unsure mark when the call never ran, and stops the pass', async () => {
    await setup();
    await plan([B1, B2]);
    const fake = new FakeCalendar();
    // The list answers, then the first create is refused before it runs.
    const realCall = fake.callTool.bind(fake);
    let n = 0;
    fake.callTool = async (s, t, i) => {
      if (t === 'create_event' && n++ === 0) throw Object.assign(new Error('reauth'), { code: 'needs_reauth' });
      return realCall(s, t, i);
    };
    const r = await runPass(fake, NOW);
    expect(r).toMatchObject({ error: 'needs_reauth', created: 0 });
    expect(fake.mine()).toEqual([]);
    expect(await calendarLinkRepo.all()).toEqual([]);
  });

  it('retries a read once when it is retryable, never a write', async () => {
    await setup();
    await plan([B1]);
    const fake = new FakeCalendar();
    fake.failNext = [{ code: 'server_unavailable', retryable: true }];
    const r = await runPass(fake, NOW);
    expect(r).toMatchObject({ created: 1 });
    expect(r.error).toBeUndefined();
    expect(fake.calls.map((c) => c.tool)).toEqual(['list_events', 'list_events', 'create_event']);
  });

  it('never touches events without the marker', async () => {
    await setup();
    await plan([B1]);
    const fake = new FakeCalendar();
    fake.events.set('his', {
      id: 'his', calendarId: MAIN, summary: 'Dentist', description: 'Bring the card', start: { dateTime: '2026-11-29T12:00:00+05:30' }, end: { dateTime: '2026-11-29T13:00:00+05:30' },
      created: '2026-11-01T00:00:00Z', reminders: { useDefault: true }, status: 'confirmed',
    });
    await runPass(fake, NOW);
    await plan([]);
    await runPass(fake, NOW);
    expect(fake.events.has('his')).toBe(true);
    expect(fake.calls.filter((c) => c.input.eventId === 'his')).toEqual([]);
    expect(await removeFuture(fake, MAIN, 4, NOW)).toBe(0);
    expect(fake.events.has('his')).toBe(true);
  });

  it('moves events when the calendar changes', async () => {
    await setup();
    await plan([B1]);
    const fake = new FakeCalendar();
    await runPass(fake, NOW);
    await profileRepo.updateSettingsWith((s) => ({ calendar: { ...s.calendar!, calendarId: 'family123@group.calendar.google.com', calendarName: 'Family' } }));
    const r = await runPass(fake, NOW);
    expect(r).toMatchObject({ deleted: 1, created: 1 });
    expect(fake.mine().map((e) => e.calendarId)).toEqual(['family123@group.calendar.google.com']);
  });

  it('changes the alert on every timed event when the setting changes', async () => {
    await setup();
    await plan([B1, B2]);
    const fake = new FakeCalendar();
    await runPass(fake, NOW);
    await profileRepo.updateSettingsWith((s) => ({ calendar: { ...s.calendar!, alertMin: 30 } }));
    expect(await runPass(fake, NOW)).toMatchObject({ updated: 2 });
    expect(fake.mine().map((e) => e.reminders.overrides?.[0]?.minutes)).toEqual([30, 30]);
  });

  it('does nothing while sending is off', async () => {
    await setup({ on: false });
    await plan([B1]);
    const fake = new FakeCalendar();
    expect(await runPass(fake, NOW)).toMatchObject({ off: true, calls: 0 });
  });
});

describe('turning off and removing', () => {
  it('deletes only marked events still to come and forgets their links', async () => {
    await setup();
    await plan([{ id: 'past', start: '06:00', end: '07:00', text: 'Run' }, B1, B2]);
    const fake = new FakeCalendar();
    await runPass(fake, NOW);
    expect(await removeFuture(fake, MAIN, 4, NOW)).toBe(2);
    expect(fake.mine().map((e) => e.summary)).toEqual(['Run']);
    expect((await calendarLinkRepo.all()).filter((l) => l.date >= TODAY)).toEqual([]);
  });
});

describe('the calendar to use', () => {
  it('is one named Chronicle, else his main one', () => {
    const main = { id: 'a@b.c', summary: 'a@b.c', main: true };
    const fam = { id: 'x', summary: 'Family', main: false };
    expect(chooseCalendar([fam, main])?.id).toBe('a@b.c');
    expect(chooseCalendar([fam, main, { id: 'c', summary: 'Chronicle', main: false }])?.id).toBe('c');
    expect(chooseCalendar([])).toBeUndefined();
  });
});
