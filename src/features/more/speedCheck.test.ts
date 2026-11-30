import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/data/db';
import { resetAll } from '@/data/repo';
import { seedDemo } from '@/data/seed';
import type { SampleMessage, SampleOptions, SampleResult } from '@/lib/claude/host';
import { todayKey } from '@/lib/dates';
import { SPEED_LINES, compactJson, readSpeedPrompt, runOne, runSpeedCheck, speedResultsText } from './speedCheck';

beforeEach(async () => {
  await resetAll();
  await seedDemo();
});

/** A sampler that streams, calls log and then look in two rounds, and answers. */
function sampler() {
  return vi.fn(async (input: string | SampleMessage[], opts: SampleOptions = {}): Promise<SampleResult> => {
    opts.onText?.({ text: 'Logged.', delta: 'Logged.' });
    const tool = (name: string) => opts.tools!.find((t) => t.name === name)!;
    const log = (await tool('log').execute({ numbers: { sleepHours: 7 }, routines: [{ name: 'Gym', done: true }] })) as { kept: string[] };
    await new Promise((r) => setTimeout(r, 5));
    const look = await tool('look').execute({ what: 'day', date: todayKey() });
    return { text: `${log.kept[0]} ${typeof look === 'string' ? 'read' : 'read too'}`, truncated: false, modelTierApplied: opts.modelTier };
  });
}

describe('speed check', () => {
  it('runs one line at a pace with the real prompt and stub writes: nothing is saved, look reads for real', async () => {
    const before = await db.dayLogs.toArray();
    const routineLogs = await db.routineLogs.count();
    const prompt = await readSpeedPrompt(todayKey(), new Date());
    let t = 0;
    const s = sampler();
    const run = await runOne(Object.assign(s, {}), prompt, SPEED_LINES[0], 'quick', { clock: () => (t += 100) });
    const [msgs, opts] = s.mock.calls[0]!;
    expect(opts).toMatchObject({ modelTier: 'default', effort: 'low' });
    expect((msgs as SampleMessage[])[0]!.content).toContain('## History shortened');
    expect(opts!.tools!.map((x) => x.name)).toEqual(['log', 'plan', 'propose', 'decide', 'remember', 'look', 'show', 'send_night_log']);
    expect(run).toMatchObject({ pace: 'quick', tier: 'default tier', firstMs: 100, rounds: 3, reply: "Kept: numbers, routines in today's log read" });
    expect(run.tools.map((x) => x.name)).toEqual(['log', 'look']);
    expect(run.tools[0]!.input).toBe('{"numbers":{"sleepHours":7},"routines":[{"name":"Gym","done":true}]}');
    expect(run.promptChars).toBeGreaterThan(10_000);
    expect(await db.dayLogs.toArray()).toEqual(before);
    expect(await db.routineLogs.count()).toBe(routineLogs);
  });

  it('runs nine, in line order, keeps a failure as an error, and copies as text', async () => {
    const prompt = await readSpeedPrompt(todayKey(), new Date());
    let n = 0;
    const s = vi.fn(async (_i: string | SampleMessage[], opts: SampleOptions = {}): Promise<SampleResult> => {
      n++;
      if (n === 2) throw { code: 'rate_limited', message: 'at the limit' };
      return { text: `Answer ${n} at ${opts.modelTier}`, truncated: false, modelApplied: opts.model };
    });
    const seen: string[] = [];
    const runs = await runSpeedCheck(s, prompt, (r) => seen.push(`${r.line}|${r.pace}`));
    expect(runs).toHaveLength(9);
    expect(seen.slice(0, 3)).toEqual([`${SPEED_LINES[0]}|quick`, `${SPEED_LINES[0]}|steady`, `${SPEED_LINES[0]}|deep`]);
    expect(runs[1]!.error).toBe('rate_limited: at the limit');
    expect(runs[2]!.tier).toBe('claude-opus-5-5');
    expect(runs[0]!.tier).toBe('default tier (asked)');
    const text = speedResultsText(runs);
    expect(text.split('\n')[0]).toBe('line | pace | answered by | prompt chars | first text ms | total ms | rounds | tools');
    expect(text).toContain('reply: [rate_limited: at the limit]');
  });

  it('keeps tool inputs compact', () => {
    expect(compactJson({ a: 1 })).toBe('{"a":1}');
    expect(compactJson({ a: 'x'.repeat(400) })).toHaveLength(300);
  });
});
