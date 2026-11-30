import { describe, expect, it } from 'vitest';
import type { TalkTurn } from './talk';
import { AREAS } from '@/lib/game/areas';
import type { Guide } from '@/data/types';
import { areasBlock, buildConsoleContext, buildConsoleMessages, consoleInstructions, guideBlock, potentialBlock, type ConsoleExtras } from './console';
import type { NightlyInput } from './nightly';
import { stripMoney } from './shared';

function roles(msgs: { role: string }[]): string {
  return msgs.map((m) => m.role[0]).join('');
}

function alternates(msgs: { role: string }[]): boolean {
  return msgs.length > 0 && msgs[0]!.role === 'user' && msgs.at(-1)!.role === 'user' && msgs.every((m, i) => i === 0 || m.role !== msgs[i - 1]!.role);
}

describe('buildConsoleMessages', () => {
  it('folds the context into the first message of the player and ends on the player', () => {
    const msgs = buildConsoleMessages('CONTEXT', [
      { who: 'you', text: 'slept 7 hours' },
      { who: 'gm', text: 'Logged. How was the gym?' },
      { who: 'you', text: 'skipped it' },
    ]);
    expect(roles(msgs)).toBe('uau');
    expect(msgs[0]!.content.startsWith('CONTEXT')).toBe(true);
    expect(msgs[0]!.content.endsWith('slept 7 hours')).toBe(true);
    expect(msgs[2]!.content).toBe('skipped it');
  });

  it('alternates and starts and ends on the player for windows that start on either side', () => {
    const turns: TalkTurn[] = Array.from({ length: 11 }, (_, i) => ({ who: i % 2 ? 'gm' : 'you', text: `t${i}` }));
    for (const max of [3, 4, 5, 6, 30]) {
      const msgs = buildConsoleMessages('C', turns, max);
      expect(alternates(msgs)).toBe(true);
      expect(msgs[0]!.content.startsWith('C')).toBe(true);
    }
    // Window of 4 starts on Claude (t7): it is dropped, the player's t8 carries the context.
    const four = buildConsoleMessages('C', turns, 4);
    expect(four.map((m) => m.content.split('\n\n').at(-1))).toEqual(['t8', 't9', 't10']);
  });

  it('stays safe with neighbours from one side, empty turns and a trailing answer', () => {
    const msgs = buildConsoleMessages('C', [
      { who: 'gm', text: 'hello' },
      { who: 'you', text: 'a' },
      { who: 'you', text: 'b' },
      { who: 'gm', text: '  ' },
      { who: 'gm', text: 'x' },
      { who: 'gm', text: 'y' },
      { who: 'you', text: 'c' },
      { who: 'gm', text: 'not heard yet' },
    ]);
    expect(alternates(msgs)).toBe(true);
    expect(msgs.map((m) => m.content.split('starts here.\n\n').at(-1))).toEqual(['a\n\nb', 'x\n\ny', 'c']);
  });

  it('cuts a turn that is too long', () => {
    const msgs = buildConsoleMessages('C', [{ who: 'you', text: 'x'.repeat(9000) }, { who: 'gm', text: 'ok' }, { who: 'you', text: 'y'.repeat(9000) }]);
    expect(msgs[2]!.content.length).toBeLessThanOrEqual(4000);
    expect(msgs[2]!.content).toMatch(/\[cut, too long to send whole\]$/);
  });

  it('is empty until the player has spoken', () => {
    expect(buildConsoleMessages('C', [])).toEqual([]);
    expect(buildConsoleMessages('C', [{ who: 'gm', text: 'hello' }])).toEqual([]);
  });
});

describe('potentialBlock', () => {
  it('says both lines and the share of routine weight done, with one decimal', () => {
    const md = potentialBlock(
      [{ pillar: 'BODY', points: 50, level: 10, pacePerDay: 0.25, ceilingPerDay: 1, share: 0.25, atPace: 11.2, atCeiling: 14.85 }],
      ['Mind/Calm 2.1'],
      [],
    );
    expect(md).toContain('Body: level 10.0 now; 11.2 at this pace (0.3 points a day); 14.9 with every routine done (1.0 a day); 25% of its routine weight done in the last 14 days');
    expect(md).toContain('Lowest sub-stats: Mind/Calm 2.1.');
  });
});

/* ------------------------------------------------------------------ */
/* The context                                                         */
/* ------------------------------------------------------------------ */

function input(over: Partial<NightlyInput> = {}): NightlyInput {
  return {
    date: '2026-11-25',
    dayNo: 23,
    displayName: 'Jai',
    deepMode: false,
    excludeMoney: false,
    stateOfMeMd: '# State of Me\nRuns the agency. Gym Mon to Sat.',
    goals: [],
    quietPeople: [],
    reading: [],
    skills: [],
    monthDigests: [],
    pastDays: ['D22 Tue · done: Gym · slept 6.5 h'],
    tonight: { date: '2026-11-25', dayNo: 23, routines: [], routineScore: {}, meals: [], questions: [] },
    notes: [{ time: '09:00', kind: 'life', text: 'Paid $300 for the domain.' }],
    tomorrow: { date: '2026-11-26', slots: [], routineWindows: [] },
    web: {
      nodes: [
        { id: 'n1', createdAt: 'x', updatedAt: 'x', type: 'routine', label: 'Old gym', refId: 'r-old', summaryMd: 'Retired gym habit.', facts: [], firstSeen: '2026-11-01', lastSeen: '2026-11-20', mentions: 9, importance: 5 },
        { id: 'n2', createdAt: 'x', updatedAt: 'x', type: 'person', label: 'Mentor', summaryMd: 'Quiet for three weeks.', facts: [], firstSeen: '2026-11-01', lastSeen: '2026-11-20', mentions: 3, importance: 4 },
      ],
      edges: [],
    },
    ...over,
  };
}

function extras(over: Partial<ConsoleExtras> = {}): ConsoleExtras {
  return {
    clock: '13:00',
    schedule: [],
    routines: [],
    quests: [],
    routineNames: ['Run'],
    peopleNames: ['Mentor'],
    skillNames: [],
    potential: [],
    weakest: [],
    strongest: [],
    pending: ['Add the goal "Pass the exams" (Work)', 'Archive the routine "Gym"'],
    canAct: true,
    firstTalkToday: true,
    allRoutines: [
      { id: 'r1', name: 'Run', target: 'Body/Endurance', weight: 3, days: 'Mon, Wed, Fri', window: '06:00-07:00', streak: 4, dueToday: true, doneToday: false, windowOver: true, lastDone: '2026-11-23' },
      { id: 'r2', name: 'Read', target: 'Mind/Learning', weight: 1, days: 'daily', streak: 2, dueToday: true, doneToday: true },
    ],
    goals: [{ id: 'g1', title: 'Pass the exams', pillar: 'WORK', why: 'Semester', targetDate: '2026-12-20', daysLeft: 25, milestones: ['[ ] Mock test 80%, due 2026-12-10'] }],
    promises: {
      today: [{ text: 'Call Mentor', done: false }],
      overdue: [{ text: 'Send the proposal', date: '2026-11-22', daysLate: 3 }],
      ahead: [{ text: 'Book the dentist', date: '2026-11-27' }],
    },
    planToday: [
      { start: '09:00', end: '11:00', text: 'Deep work', done: false, when: 'over' },
      { start: '15:00', end: '16:00', text: 'Revise OS', done: false, when: 'ahead' },
    ],
    timetableToday: ['10:00-12:00 DBMS lab, L2 (lab)'],
    timetableTomorrow: [],
    talks: [{ date: '2026-11-24', total: 12, turns: [{ who: 'you', text: 'Skipped the run, too tired after the late night.' }] }],
    retired: { routines: ['Old gym'], goals: ['Ten clients (parked)'], freshStartAt: '2026-11-20T10:00:00.000Z' },
    retiredIds: ['r-old'],
    ...over,
  };
}

describe('buildConsoleContext', () => {
  it('is Claude as itself, with the accountability rules and every tool documented', () => {
    const md = buildConsoleContext(input(), extras());
    expect(md).toContain('You are Claude, talking with Jai');
    expect(md).not.toContain('You are the game master');
    expect(md).toContain('## Holding them to what they said');
    expect(md).toContain('## When life changes');
    for (const t of ['log:', 'plan:', 'propose:', 'decide:', 'look:', 'remember:', 'send_night_log']) expect(md).toContain(t);
    for (const k of ['add_goal', 'update_goal', 'close_goal', 'add_milestone', 'add_routine', 'update_routine', 'archive_routine', 'set_targets', 'set_timetable', 'set_state_of_me', 'fresh_start', 'add_person', 'rate_skill', 'set_substat']) {
      expect(md).toContain(`- ${k}:`);
    }
    expect(md).not.toContain('read aloud');
  });

  it('documents decide in one call with numbers that hold for the answer, the night after midnight, and the fresh start first', () => {
    const md = buildConsoleContext(input(), extras());
    expect(md).toContain('"yes to 1 and 3, not 2" is apply [1, 3], drop [2]');
    expect(md).toContain('they stay the same for the whole answer');
    expect(md).not.toContain('is two calls');
    expect(md).toContain("Times from 00:00 to the rollover are that day's night, after midnight");
    expect(md).toContain('A block cannot run past the rollover');
    expect(md).toContain('A fresh_start always applies first, wherever it is in the list');
    expect(md).toContain("start, end ('HH:MM' 24-hour, start before end)");
    expect(md).toContain('goal (the goal\'s title or id; goalId works too)');
  });

  it('asks for a short answer when it will be spoken', () => {
    expect(buildConsoleContext(input(), extras({ spoken: true }))).toContain('This answer will be read aloud. Keep it under about 90 words');
  });

  it('runs the setup when there is no routine and no active goal', () => {
    const md = buildConsoleContext(input(), extras({ setup: true, allRoutines: [], goals: [] }));
    expect(md).toContain('## Setup\nThere is no routine and no active goal yet, so this talk is the setup.');
    expect(md).toContain('rate_skill');
    expect(buildConsoleContext(input(), extras())).toContain('## Starting over, and setting stats');
  });

  it('says the gap in numbers: routines, plan and promises, with days late', () => {
    const md = buildConsoleContext(input(), extras());
    expect(md).toContain('This is their first talk today');
    expect(md).toContain('Routines: 1 of 2 done, weight 1 of 4. Not done, window over: Run (window 06:00-07:00 over).');
    expect(md).toContain('Plan: 2 blocks, 1 over (0 marked done).');
    expect(md).toContain('- 09:00-11:00 Deep work: over, not marked done');
    expect(md).toContain('Promises for today: [ ] Call Mentor');
    expect(md).toContain('Overdue promises: Send the proposal (from 2026-11-22, 3 days late)');
    expect(md).toContain('Promised for later: Book the dentist (2026-11-27)');
  });

  it('lists routines and goals with ids, the timetable, the numbered proposals and the recent talks', () => {
    const md = buildConsoleContext(input(), extras());
    expect(md).toContain('- Run [id r1] Body/Endurance, weight 3, Mon, Wed, Fri, 06:00-07:00, streak 4, last done 2026-11-23: due today, open');
    expect(md).toContain('- Pass the exams [id g1] Work, by Sunday, 20 December (25 days left). Why: Semester\n  [ ] Mock test 80%, due 2026-12-10');
    expect(md).toContain('## Fixed timetable\nToday: \n- 10:00-12:00 DBMS lab, L2 (lab)\nTomorrow: nothing fixed.');
    expect(md).toContain('## Proposed, waiting for a yes\n1. Add the goal "Pass the exams" (Work)\n2. Archive the routine "Gym"');
    expect(md).toContain('Tuesday, 24 November (12 turns, last 1):\nThem: Skipped the run, too tired after the late night.');
  });

  it('keeps retired routines and goals out of the present: labelled as history, their web nodes left out', () => {
    const md = buildConsoleContext(input(), extras({ stateOfMeBeforeFreshStart: '2026-11-20T10:00:00.000Z' }));
    expect(md).toContain('## Not current');
    expect(md).toContain('Archived routines: Old gym.');
    expect(md).toContain('Goals no longer active: Ten clients (parked).');
    expect(md).not.toContain('Retired gym habit.');
    expect(md).toContain('Quiet for three weeks.');
    expect(md).toContain('(Written before they started fresh on Friday, 20 November');
  });

  it('strips money from the whole context with excludeMoney, and the instructions survive it untouched', () => {
    expect(buildConsoleContext(input(), extras())).toContain('$300');
    const md = buildConsoleContext(input(), extras({ excludeMoney: true }));
    expect(md).not.toContain('$300');
    for (const canAct of [true, false]) {
      for (const setup of [true, false]) {
        const text = consoleInstructions(input(), { canAct, setup, spoken: true });
        expect(stripMoney(text)).toBe(text);
      }
    }
  });

  it('lists every life area with its counts, and the money area survives excludeMoney', () => {
    const areas = AREAS.map((a) => ({ id: a.id, label: a.label, scope: a.scope, goals: a.id === 'money' ? 1 : 0, routines: a.id === 'body' ? 2 : 0, notNowUntil: a.id === 'home' ? '2026-12-04' : undefined }));
    const md = buildConsoleContext(input(), extras({ areas, excludeMoney: true }));
    expect(md).toContain('## Life areas\n2 of 11 have something set.\n- Body [body] (training, sleep, food): 2 routines');
    expect(md).toContain('- Money [money] (earning, spending, saving, investing): 1 goal');
    expect(md).toContain('- Direction [direction] (purpose, the next one to five years): nothing set yet');
    expect(md).toContain('- Home [home] (admin, errands, the space he lives in): nothing set yet; not now, leave it until Friday, 4 December');
    expect(areasBlock(undefined)).toBeUndefined();
    // A stored area shows on its row.
    const withArea = buildConsoleContext(input(), extras({ goals: [{ id: 'g1', title: 'Fund', pillar: 'WORK', why: '', milestones: [], area: 'Money' }] }));
    expect(withArea).toContain('- Fund [id g1] Work, area Money, no date');
  });

  it('lets areas fill in as life brings them up, takes "not now", and re-plans across areas', () => {
    for (const setup of [true, false]) {
      const md = consoleInstructions(input(), { canAct: true, setup });
      expect(md).toContain('## Life areas');
      expect(md).toContain('Areas fill in as life brings them up. Never interview them area by area');
      expect(md).toContain('An area with nothing set is fine: do not nag about it');
      expect(md).not.toContain('cover every area');
      expect(md).not.toContain('one life area at a time');
      expect(md).toContain('as a fact of type topic on the label "Life areas"');
      expect(md).toContain('do not raise that area again for two weeks');
      expect(md).toContain('across the life areas, not only the one they named');
      expect(md).toContain('the money area still stays');
      expect(md).toContain('give area on every add_goal and add_routine');
    }
  });

  it('runs a small setup: three anchors and the next two weeks, then stops; grows by one holding routine a day', () => {
    for (const setup of [true, false]) {
      const md = consoleInstructions(input(), { canAct: true, setup });
      expect(md).toContain('Ask for three anchors only');
      expect(md).toContain('When they sleep and wake');
      expect(md).toContain('One thing for the body.');
      expect(md).toContain('One thing for work or study.');
      expect(md).toContain('anything with a date in the next two weeks');
      expect(md).toContain('let them live a day');
      expect(md).toContain('## Growing the game slowly');
      expect(md).toContain('At most one new routine a day, and only when the newest one is holding');
      expect(md).toContain('propose a State of Me');
    }
    expect(consoleInstructions(input(), { canAct: true, setup: false })).toContain('If they want to start over, propose fresh_start');
  });

  it('shows whether each routine is holding', () => {
    const md = buildConsoleContext(
      input(),
      extras({
        allRoutines: [
          { id: 'r1', name: 'Run', target: 'Body/Endurance', weight: 3, days: 'daily', streak: 4, dueToday: false, doneToday: false, record: { done: 5, due: 6, since: '2026-11-19' } },
          { id: 'r2', name: 'Read', target: 'Mind/Learning', weight: 1, days: 'daily', streak: 2, dueToday: false, doneToday: false, record: { done: 9, due: 14 } },
        ],
      }),
    );
    expect(md).toContain('done 5 of 6 due days since it was added on 2026-11-19');
    expect(md).toContain('done 9 of 14 due days in the last 14');
  });

  it('says plainly when this view cannot run tools', () => {
    expect(buildConsoleContext(input(), extras({ canAct: false }))).toContain('This view cannot run your tools');
  });
});

describe("Claude's read in the console prompt", () => {
  const md = consoleInstructions({ displayName: 'Jai' } as NightlyInput, { canAct: true });

  it('says when no read has been written yet, and leaves the block out for old callers', () => {
    expect(guideBlock(null, '2026-11-25')).toMatch(/## Your read\nNone has been written yet/);
    expect(guideBlock(undefined, '2026-11-25')).toBeUndefined();
  });

  it('lists the overall read, each area and the picks with status and age', () => {
    const guide: Guide = {
      overall: 'Two clients, sleep at 6.1 h.',
      at: '2026-11-24T12:00:00',
      areas: [{ area: 'money', state: '2 clients', next: 'Pitch a third', at: '2026-11-24T12:00:00' }],
      picks: [
        { id: 'a', kind: 'book', title: 'Atomic Habits', by: 'James Clear', why: 'Gym streak', addedAt: '2026-11-20T12:00:00', status: 'dismissed' },
        { id: 'b', kind: 'habit', title: 'Lights out 23:30', why: 'Sleep 6.1 h', addedAt: '2026-11-25T12:00:00', status: 'new' },
      ],
    };
    const b = guideBlock(guide, '2026-11-25')!;
    expect(b).toContain('Written yesterday.');
    expect(b).toContain('Overall: Two clients, sleep at 6.1 h.');
    expect(b).toContain('- Money [money]: 2 clients Next: Pitch a third (yesterday)');
    expect(b).toMatch(/No read yet: Body, Looks/);
    expect(b).toContain('- [book] Atomic Habits by James Clear: Gym streak (dismissed, added 5 days ago)');
    expect(b).toContain('(not answered yet, added today)');
  });

  it('writes every rule into the instructions', () => {
    for (const rule of [
      'Keep the read current',
      'at most once per answer',
      'When there is no read yet and you know enough, write the first one',
      'lead with the next moves that matter most today',
      'at most three new picks in a talk',
      'its title, its author and why now',
      'Never repeat a pick they dismissed',
      'progress in small steps',
      'an injury that a professional should look at',
      'concrete techniques and time blocks',
      'no picks, no signals, no predictions',
      "amounts as the product's label gives them",
      'not a diagnosis or a prescription',
      'dermatologist or doctor first',
      'Never megadoses, never prescription-only or performance-enhancing drugs, never a rapid cut',
      '"(with a photo)"',
      'offer to log it with the log tool',
      'never diagnose',
      'Never identify a person from their face',
    ])
      expect(md).toContain(rule);
    expect(stripMoney(md)).toBe(md);
  });

  it('documents the new remember fields', () => {
    const tools = md.slice(md.indexOf('## How the tools work'));
    for (const f of ['overall', 'areas [{area, state, next}]', 'picks [{kind book|supplement|training|study|earning|habit|tool|other, title, by', 'why', 'dropPicks']) expect(tools).toContain(f);
  });
});

describe('plans that fit what they do', () => {
  it('carries "What actually gets done" and the rules for planning to it', () => {
    const block = '## What actually gets done\nFree days: 6 h planned a day, 2.5 h ticked done (8 days with a plan).';
    const md = buildConsoleContext(input(), extras({ capacity: block }));
    expect(md).toContain(block);
    expect(md).toContain('## Plans that fit what they really do');
    expect(md).toContain('say the two numbers and cut the plan');
    expect(md).toContain('best record');
    expect(md).toContain('under one in four');
    expect(md).toContain('"not ticked", not "missed"');
    expect(buildConsoleContext(input(), extras())).not.toContain('## What actually gets done');
  });

  it('names log blocks in "How the tools work"', () => {
    expect(consoleInstructions(input(), { canAct: true })).toContain("blocks [{text, done}]: ticks a block of today's plan");
  });
});

describe('say and do', () => {
  it('gives the kept count and the rule for it', () => {
    const line = 'Promises kept: 3 of 8 in the last 7 days; 5 of 7 in the 7 days before.';
    const md = buildConsoleContext(input(), extras({ sayDo: line }));
    expect(md).toContain(line);
    expect(md).toContain('Say the number when it matters');
    expect(md).toContain('When it is rising, credit it in a few words');
    expect(md).toContain('When it is under half, make fewer promises with them, not more');
  });
});
