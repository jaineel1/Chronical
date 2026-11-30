/** The real tools with one made-up part in the list: what a feature gets by writing a part. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssistantPart } from './partTypes';

vi.mock('@/features/upcoming/part', () => {
  const part: AssistantPart = {
    id: 'upcoming',
    shelf: { label: 'Coming up', path: '/upcoming' },
    fields: { plan: { dates: { type: 'array', items: { type: 'object' } } }, log: { zeta: { type: 'string' } }, remember: { eta: { type: 'string' } } },
    run: {
      plan: async (input, run) => {
        for (const d of Array.isArray(input.dates) ? (input.dates as { text?: string }[]) : []) {
          if (d.text) run.keep(`Dated: ${d.text}`);
          else run.problem('A date needs a text.');
        }
      },
      log: async (input, run) => {
        if (input.zeta) run.keep(`Zeta ${String(input.zeta)} on ${run.date}`);
      },
      remember: async (input, run) => {
        if (input.eta) run.keep(`Eta ${String(input.eta)}`);
      },
    },
    looks: { horizon: async (_input, at) => `Nothing ahead of ${at.date}.` },
    screens: { upcoming: { path: '/upcoming', label: 'what is coming up' } },
    describe: { plan: 'Also files anything with a date.' },
  };
  return { upcomingPart: part };
});

import { profileRepo, resetAll } from '@/data/repo';
import { runLog, runPlanWithParts, runRemember, runShow, voiceTools } from './commands';
import { runLook } from './look';
import { makeHost } from './testHost';

type Json = Record<string, unknown>;
const props = (name: string, host = makeHost().host) => (voiceTools(host).find((t) => t.name === name)!.inputSchema as Json).properties as Json;

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('a part, through the tools', () => {
  it('adds its fields, its look kind, its screen and its clause', () => {
    expect(Object.keys(props('plan'))).toContain('dates');
    expect(Object.keys(props('log'))).toContain('zeta');
    expect(Object.keys(props('remember'))).toContain('eta');
    expect((props('look').what as Json).enum).toContain('horizon');
    expect((props('show').screen as Json).enum).toContain('upcoming');
    expect(voiceTools(makeHost().host).find((t) => t.name === 'plan')!.description).toMatch(/ Also files anything with a date\.$/);
  });

  it('plan with only the part field writes no day plan and does not fail for having no blocks', async () => {
    const h = makeHost();
    const r = (await runPlanWithParts(h.host, { date: 'today', dates: [{ text: 'OS exam' }, {}] })) as { kept: string[]; problems: string[]; plan?: unknown };
    expect(r.kept).toEqual(['Dated: OS exam']);
    expect(r.problems).toEqual(['A date needs a text.']);
    expect(r.plan).toBeUndefined();
    expect(h.kept).toEqual([{ shelf: 'part', text: 'Dated: OS exam', label: 'Coming up', path: '/upcoming' }]);
  });

  it('plan with blocks and the part field does both', async () => {
    const h = makeHost();
    const r = (await runPlanWithParts(h.host, { date: 'tomorrow', blocks: [{ start: '09:00', end: '10:00', text: 'Revise' }], dates: [{ text: 'OS exam' }] })) as { kept: string[]; plan?: { plan: string[] } };
    expect(r.kept).toEqual(['Dated: OS exam']);
    expect(r.plan?.plan).toEqual(['09:00-10:00 Revise']);
  });

  it('plan without the part field is the plan as before', async () => {
    const r = (await runPlanWithParts(makeHost().host, { date: 'tomorrow', blocks: [{ start: '09:00', end: '10:00', text: 'Revise' }] })) as { plan: string[] };
    expect(r.plan).toEqual(['09:00-10:00 Revise']);
    await expect(runPlanWithParts(makeHost().host, { date: 'tomorrow' })).rejects.toThrow();
  });

  it('a bad day plan does not lose what the part kept', async () => {
    const r = (await runPlanWithParts(makeHost().host, { date: 'never', blocks: [{ start: '09:00', end: '10:00', text: 'Revise' }], dates: [{ text: 'OS exam' }] })) as { kept: string[]; problems: string[] };
    expect(r.kept).toEqual(['Dated: OS exam']);
    expect(r.problems.length).toBe(1);
  });

  it('log and remember with only the part field keep it', async () => {
    const h = makeHost();
    expect((await runLog(h.host, { zeta: 'x' })).kept).toEqual([`Zeta x on ${h.host.date}`]);
    expect((await runRemember(h.host, { eta: 'y' })).kept).toEqual(['Eta y']);
    await expect(runLog(makeHost().host, {})).rejects.toThrow('Nothing to log');
  });

  it('look reads the part kind, and names it when the kind is unknown', async () => {
    const host = makeHost().host;
    expect(await runLook(host, { what: 'horizon' })).toBe(`Nothing ahead of ${host.date}.`);
    await expect(runLook(host, { what: 'nope' })).rejects.toThrow(/origin, horizon/);
  });

  it('show opens the part screen', () => {
    const h = makeHost();
    runShow(h.host, { screen: 'upcoming' });
    expect(h.kept.at(-1)).toMatchObject({ shelf: 'screen', text: 'Opened what is coming up' });
  });
});
