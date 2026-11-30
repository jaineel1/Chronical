import { describe, expect, it } from 'vitest';
import type { CalendarLink, DatedItem, Routine, TimetableEntry } from '@/data/types';
import {
  alertOf,
  descriptionOf,
  eventMatches,
  fingerprint,
  gameMinute,
  keeperOf,
  markerOf,
  planOps,
  problemLine,
  spanOf,
  summaryOf,
  wallClock,
  wantedEvents,
  whatOf,
  type MirrorInput,
} from './mirror';

const base = { createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' };
// Sun 29 Nov 2026, 08:00 local.
const NOW = new Date(2026, 10, 29, 8, 0, 0);

function input(over: Partial<MirrorInput> = {}): MirrorInput {
  return {
    today: '2026-11-29',
    now: NOW,
    rolloverHour: 4,
    what: { plan: true, dated: true, routines: true, classes: false },
    alertMin: 10,
    plans: [],
    dated: [],
    routines: [],
    routinesDone: new Set(),
    timetable: [],
    ...over,
  };
}

function dated(over: Partial<DatedItem>): DatedItem {
  return { id: 'd1', text: 'OS mid-sem', kind: 'exam', date: '2026-12-01', ...base, ...over };
}

function routine(over: Partial<Routine>): Routine {
  return {
    id: 'r1', name: 'Gym', pillar: 'BODY', subStat: 'Strength', weight: 3, days: [], window: '06:00-07:30', upside: '', cost: '',
    streak: 0, shields: 1, archived: false, sortOrder: 0, ...base, ...over,
  };
}

function link(over: Partial<CalendarLink>): CalendarLink {
  return { id: 'l1', key: 'plan:2026-11-29:b1', date: '2026-11-29', sent: 'x', eventId: 'ev1', ...base, ...over };
}

describe('settings', () => {
  it('mirror plan, dates and routines by default, classes only when switched on', () => {
    expect(whatOf(undefined)).toEqual({ plan: true, dated: true, routines: true, classes: false });
    expect(whatOf({ on: true, what: { plan: false, classes: true } })).toEqual({ plan: false, dated: true, routines: true, classes: true });
    expect(alertOf(undefined)).toBe(10);
    expect(alertOf({ on: true, alertMin: 0 })).toBe(0);
    expect(alertOf({ on: true, alertMin: -3 })).toBe(10);
  });
});

describe('times', () => {
  it('put the small hours of a game day on the next calendar date, and 24:00 at midnight', () => {
    expect(gameMinute('01:00', 4)).toBe(25 * 60);
    expect(gameMinute('04:00', 4)).toBe(4 * 60);
    expect(wallClock('2026-11-28', gameMinute('01:00', 4)!)).toBe('2026-11-29T01:00:00');
    expect(wallClock('2026-11-28', gameMinute('24:00', 4)!)).toBe('2026-11-29T00:00:00');
    expect(spanOf('22:00', '24:00', 4)).toEqual({ s: 1320, e: 1440 });
    expect(spanOf('23:00', '00:30', 4)).toEqual({ s: 1380, e: 1470 });
    // With no rollover, an end before the start still runs past midnight when that is under 12 hours.
    expect(spanOf('23:00', '00:30', 0)).toEqual({ s: 1380, e: 1470 });
    expect(spanOf('09:00', '08:00', 4)).toBeUndefined();
    expect(spanOf('9am', '10:00', 4)).toBeUndefined();
    expect(spanOf('10:00', '10:00', 4)).toBeUndefined();
  });
});

describe('wantedEvents', () => {
  it("sends today's and tomorrow's plan blocks as timed events with the alert", () => {
    const out = wantedEvents(
      input({
        plans: [
          { date: '2026-11-29', plan: [{ id: 'b1', start: '09:00', end: '11:00', text: 'Deep work: invoicing' }, { id: 'b2', start: '01:00', end: '02:00', text: 'Late read' }] },
          { date: '2026-11-30', plan: [{ id: 'b3', start: '07:00', end: '24:00', text: 'x'.repeat(200) }] },
          { date: '2026-12-01', plan: [{ id: 'b4', start: '07:00', end: '08:00', text: 'Too far' }] },
        ],
      }),
    );
    expect(out.map((e) => [e.key, e.start, e.end])).toEqual([
      ['plan:2026-11-29:b1', '2026-11-29T09:00:00', '2026-11-29T11:00:00'],
      ['plan:2026-11-29:b2', '2026-11-30T01:00:00', '2026-11-30T02:00:00'],
      ['plan:2026-11-30:b3', '2026-11-30T07:00:00', '2026-12-01T00:00:00'],
    ]);
    expect(out[0]).toMatchObject({ allDay: false, alertMin: 10, summary: 'Deep work: invoicing' });
    expect(out[0]!.description.split('\n').at(-1)).toBe('chronicle:plan:2026-11-29:b1');
    expect(out[2]!.summary.length).toBe(120);
  });

  it('takes a done block off the calendar while it is still to come, and leaves it once it has started', () => {
    const out = wantedEvents(
      input({ plans: [{ date: '2026-11-29', plan: [{ id: 'early', start: '07:00', end: '07:30', text: 'Run', done: true }, { id: 'later', start: '18:00', end: '19:00', text: 'Call', done: true }] }] }),
    );
    expect(out.map((e) => [e.key, e.frozen])).toEqual([['plan:2026-11-29:early', true]]);
  });

  it('sends dated items from today to 14 days ahead: timed for 30 minutes whatever work is left, untimed all day', () => {
    const out = wantedEvents(
      input({
        dated: [
          dated({ id: 'a', time: '09:30' }),
          dated({ id: 'b', time: '17:00', hoursLeft: 2.5 }),
          dated({ id: 'c', time: '10:00', hoursLeft: 40 }),
          dated({ id: 'd', date: '2026-12-02' }),
          dated({ id: 'late', date: '2026-11-28' }),
          dated({ id: 'far', date: '2026-12-14' }),
          dated({ id: 'done', date: '2026-12-03', doneAt: '2026-11-29T07:00:00.000Z' }),
          dated({ id: 'dropped', date: '2026-12-03', time: '09:00', droppedAt: '2026-11-29T07:00:00.000Z' }),
          dated({ id: 'edge', date: '2026-12-13' }),
        ],
      }),
    );
    expect(out.map((e) => [e.key, e.start, e.end, e.allDay])).toEqual([
      ['dated:a', '2026-12-01T09:30:00', '2026-12-01T10:00:00', false],
      ['dated:b', '2026-12-01T17:00:00', '2026-12-01T17:30:00', false],
      ['dated:c', '2026-12-01T10:00:00', '2026-12-01T10:30:00', false],
      ['dated:d', '2026-12-02T00:00:00', '2026-12-03T00:00:00', true],
      ['dated:edge', '2026-12-13T00:00:00', '2026-12-14T00:00:00', true],
    ]);
    expect(out.find((e) => e.allDay)?.alertMin).toBeUndefined();
  });

  it('sends routine windows on their weekdays, today and tomorrow; a done one still to come goes', () => {
    // 29 Nov is a Sunday (0), 30 Nov a Monday (1).
    const out = wantedEvents(
      input({
        routines: [routine({ id: 'gym', days: [1] }), routine({ id: 'skin', name: 'Skincare', window: '22:00-22:30' }), routine({ id: 'old', archived: true }), routine({ id: 'nowin', window: undefined })],
        routinesDone: new Set(['skin:2026-11-29']),
      }),
    );
    expect(out.map((e) => e.key)).toEqual(['routine:gym:2026-11-30', 'routine:skin:2026-11-30']);
  });

  it('sends classes only when switched on, never breaks, with the room in the description', () => {
    const entry = (over: Partial<TimetableEntry>): TimetableEntry => ({ id: 't1', day: 1, start: '10:00', end: '11:00', title: 'Operating systems', kind: 'class', room: 'B204', ...base, ...over });
    const timetable = [entry({}), entry({ id: 't2', kind: 'break', title: 'Lunch' }), entry({ id: 't3', to: '2026-11-01' })];
    expect(wantedEvents(input({ timetable }))).toEqual([]);
    const out = wantedEvents(input({ timetable, what: { plan: true, dated: true, routines: true, classes: true } }));
    expect(out.map((e) => e.key)).toEqual(['class:t1:2026-11-30']);
    expect(out[0]!.description.split('\n')[0]).toBe('B204');
  });

  it('switches each kind off', () => {
    const out = wantedEvents(
      input({
        what: { plan: false, dated: false, routines: false, classes: false },
        plans: [{ date: '2026-11-29', plan: [{ id: 'b1', start: '09:00', end: '10:00', text: 'x' }] }],
        dated: [dated({})],
        routines: [routine({})],
      }),
    );
    expect(out).toEqual([]);
  });

  it('changes the fingerprint with anything sent', () => {
    const e = { summary: 'Gym', description: descriptionOf('k'), start: '2026-11-29T06:00:00', end: '2026-11-29T07:00:00', allDay: false, alertMin: 10 };
    expect(fingerprint(e)).toBe(fingerprint({ ...e }));
    expect(fingerprint(e)).not.toBe(fingerprint({ ...e, alertMin: 15 }));
    expect(fingerprint(e)).not.toBe(fingerprint({ ...e, summary: 'Gym!' }));
    expect(fingerprint(e).startsWith('t')).toBe(true);
    expect(fingerprint({ ...e, allDay: true }).startsWith('d')).toBe(true);
    expect(summaryOf('  ')).toBe('Chronicle');
  });
});

describe('planOps', () => {
  const want = wantedEvents(input({ plans: [{ date: '2026-11-29', plan: [{ id: 'b1', start: '09:00', end: '10:00', text: 'Write' }] }] }))[0]!;

  it('creates what has no link, updates what changed, deletes what went, forgets what went and has passed', () => {
    expect(planOps([want], [], undefined, NOW).ops).toEqual([{ kind: 'create', want }]);
    const same = link({ sent: want.sent });
    expect(planOps([want], [same], undefined, NOW).ops).toEqual([]);
    const old = link({ sent: 't-old' });
    expect(planOps([want], [old], undefined, NOW).ops).toEqual([{ kind: 'update', want, link: old }]);
    const gone = link({ key: 'plan:2026-11-29:zz', start: '2026-11-29T12:00:00' });
    const past = link({ id: 'l2', key: 'plan:2026-11-29:yy', start: '2026-11-29T07:00:00' });
    const plan = planOps([], [gone, past], undefined, NOW);
    expect(plan.ops).toEqual([{ kind: 'delete', link: gone }]);
    expect(plan.forget).toEqual([past]);
  });

  it('replaces an event that flipped to all day or sits on another calendar, and sets unsure links aside', () => {
    const flipped = link({ sent: 'dabc' });
    expect(planOps([want], [flipped], undefined, NOW).ops).toEqual([{ kind: 'delete', link: flipped, then: want }]);
    const elsewhere = link({ sent: want.sent, calendarId: 'family' });
    expect(planOps([want], [elsewhere], undefined, NOW).ops).toEqual([{ kind: 'delete', link: elsewhere, then: want }]);
    const unsure = link({ unsure: true });
    const plan = planOps([want], [unsure], undefined, NOW);
    expect(plan.ops).toEqual([]);
    expect(plan.unsure).toEqual([unsure]);
  });

  it('never touches a frozen thing', () => {
    expect(planOps([{ ...want, frozen: true }], [], undefined, NOW).ops).toEqual([]);
    expect(planOps([{ ...want, frozen: true }], [link({ sent: 'old' })], undefined, NOW).ops).toEqual([]);
  });
});

describe('events', () => {
  it('read the marker from the last line, also through HTML', () => {
    expect(markerOf('From Chronicle.\nchronicle:dated:abc')).toBe('dated:abc');
    expect(markerOf('From Chronicle.<br>chronicle:plan:2026-11-29:b1')).toBe('plan:2026-11-29:b1');
    expect(markerOf('chronicle:dated:abc\nsomething he typed')).toBeUndefined();
    expect(markerOf('Lunch with Rajan')).toBeUndefined();
    expect(markerOf(undefined)).toBeUndefined();
  });

  it('match an event that already says what is wanted, reminders included', () => {
    const w = wantedEvents(input({ plans: [{ date: '2026-11-29', plan: [{ id: 'b1', start: '09:00', end: '10:00', text: 'Write' }] }] }))[0]!;
    const ev = {
      id: 'e',
      summary: 'Write',
      description: w.description,
      start: { dateTime: '2026-11-29T09:00:00+05:30' },
      end: { dateTime: '2026-11-29T10:00:00+05:30' },
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 10 }] },
    };
    expect(eventMatches(ev, w)).toBe(true);
    expect(eventMatches({ ...ev, reminders: { useDefault: true } }, w)).toBe(false);
    expect(eventMatches({ ...ev, summary: 'Other' }, w)).toBe(false);
    expect(eventMatches({ ...ev, start: { dateTime: '2026-11-29T09:30:00+05:30' } }, w)).toBe(false);
  });

  it('keep the linked event of twins, else the oldest', () => {
    const a = { id: 'a', created: '2026-11-02T00:00:00Z' };
    const b = { id: 'b', created: '2026-11-01T00:00:00Z' };
    expect(keeperOf([a, b])?.id).toBe('b');
    expect(keeperOf([a, b], 'a')?.id).toBe('a');
  });

  it('give one plain line per code', () => {
    expect(problemLine('server_not_connected')).toBe('Add Google Calendar in Claude: Settings, Connectors.');
    for (const code of ['needs_reauth', 'not_in_manifest', 'approval_required', 'blocked_by_policy', 'whatever']) expect(problemLine(code)).toMatch(/\.$/);
    expect(new Set(['needs_reauth', 'not_in_manifest', 'approval_required', 'blocked_by_policy'].map(problemLine)).size).toBe(4);
  });
});
