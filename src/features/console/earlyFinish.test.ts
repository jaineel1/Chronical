import { describe, expect, it, vi } from 'vitest';
import type { SampleTool } from '@/lib/claude/host';
import { cleanResult, endsSentence, watchFirstRound } from './earlyFinish';

function deferred() {
  let resolve: (v: unknown) => void = () => undefined;
  let reject: (e: unknown) => void = () => undefined;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function tool(name: string, run: () => unknown): SampleTool {
  return { name, description: name, execute: run };
}

/** Runs the queued ticks by hand. */
function ticks() {
  const queue: (() => void)[] = [];
  return { tick: (fn: () => void) => void queue.push(fn), flush: () => queue.splice(0).forEach((fn) => fn()) };
}

describe('cleanResult', () => {
  it('is clean with no trouble, and not with problems, failures, clashes or skips, also inside a plan', () => {
    expect(cleanResult({ kept: ['Weight 71.4'], problems: [] })).toBe(true);
    expect(cleanResult(undefined)).toBe(true);
    expect(cleanResult({ date: 'x', plan: ['a'], problems: [] })).toBe(true);
    expect(cleanResult({ kept: [], problems: ['There is no routine called "Swim".'] })).toBe(false);
    expect(cleanResult({ applied: ['1'], failed: ['2'] })).toBe(false);
    expect(cleanResult({ plan: ['a'], overlaps: ['Gym sits on Maths'], problems: [] })).toBe(false);
    expect(cleanResult({ kept: ['x'], problems: [], plan: { plan: [], problems: ['bad block'] } })).toBe(false);
  });
});

describe('endsSentence', () => {
  it('needs a full stop, a question mark, an exclamation mark or an ellipsis at the end', () => {
    for (const t of ['Logged.', 'Logged 7 hours and the gym. ', 'Done?', '"Noted under Agency pricing."', 'Fine (both are in).']) expect(endsSentence(t), t).toBe(true);
    for (const t of ['', 'Logged', 'Logged 7 hours and', '.', 'At 7:']) expect(endsSentence(t), t).toBe(false);
  });
});

describe('watchFirstRound', () => {
  it('decides once, after a tick, when every call has settled; clean for log and plan', async () => {
    const t = ticks();
    const a = deferred();
    const b = deferred();
    const seen = vi.fn();
    const round = watchFirstRound([tool('log', () => a.promise), tool('plan', () => b.promise)], seen, t.tick);
    const pa = round.tools[0]!.execute({});
    const pb = round.tools[1]!.execute({});
    a.resolve({ kept: ['x'], problems: [] });
    await pa;
    t.flush();
    expect(seen).not.toHaveBeenCalled();
    b.resolve({ plan: [], problems: [] });
    await pb;
    t.flush();
    expect(seen).toHaveBeenCalledWith(true);
    expect(round.settled).toBe(true);
    // A later round passes straight through and decides nothing again.
    await round.tools[0]!.execute({});
    t.flush();
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('a call that starts before the tick is part of the same round', async () => {
    const t = ticks();
    const seen = vi.fn();
    const later = deferred();
    const round = watchFirstRound([tool('log', async () => ({ problems: [] })), tool('remember', () => later.promise)], seen, t.tick);
    await round.tools[0]!.execute({});
    // One after another: the second starts before the tick runs.
    const p = round.tools[1]!.execute({});
    t.flush();
    expect(seen).not.toHaveBeenCalled();
    later.resolve({ kept: ['x'], problems: ['A fact needs a label and a sentence.'] });
    await p;
    t.flush();
    expect(seen).toHaveBeenCalledWith(false);
  });

  it('is not clean after look, propose or send_night_log, or a call that throws', async () => {
    for (const name of ['look', 'propose', 'send_night_log']) {
      const t = ticks();
      const seen = vi.fn();
      const round = watchFirstRound([tool(name, async () => 'text')], seen, t.tick);
      await round.tools[0]!.execute({});
      t.flush();
      expect(seen, name).toHaveBeenCalledWith(false);
    }
    const t = ticks();
    const seen = vi.fn();
    const round = watchFirstRound([tool('log', () => Promise.reject(new Error('Nothing was logged.')))], seen, t.tick);
    await expect(round.tools[0]!.execute({})).rejects.toThrow('Nothing was logged.');
    t.flush();
    expect(seen).toHaveBeenCalledWith(false);
    const sync = watchFirstRound([tool('show', () => { throw new Error('no screen'); })], seen, t.tick);
    expect(() => sync.tools[0]!.execute({})).toThrow('no screen');
    t.flush();
    expect(seen).toHaveBeenLastCalledWith(false);
  });
});
