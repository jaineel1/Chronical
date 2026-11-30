import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { failoverState, hostVoiceDead, killHostVoice, killMic, micDead, resetFailover, reviveMic, subscribeFailover, watchStart, type StartSignal } from './failover';

beforeEach(() => {
  vi.useFakeTimers();
  resetFailover();
});
afterEach(() => vi.useRealTimers());

/** A sign source the test fires. */
function signs() {
  let fire: ((s: StartSignal) => void) | undefined;
  const off = vi.fn();
  return {
    listen: (f: (s: StartSignal) => void) => {
      fire = f;
      return off;
    },
    fire: (s: StartSignal) => fire?.(s),
    off,
  };
}

describe('watchStart', () => {
  it('begins synchronously and is started by a sign', async () => {
    const s = signs();
    const begin = vi.fn(() => new Promise(() => undefined));
    const w = watchStart({ begin, listen: s.listen, timeoutMs: 1500 });
    expect(begin).toHaveBeenCalledTimes(1);
    s.fire(true);
    await expect(w.outcome).resolves.toEqual({ kind: 'started' });
    expect(s.off).toHaveBeenCalled();
  });

  it('a sign fired inside begin (before it returns) counts', async () => {
    let fire: ((s: StartSignal) => void) | undefined;
    const w = watchStart({
      begin: () => fire?.(true),
      listen: (f) => {
        fire = f;
        return () => undefined;
      },
      timeoutMs: 1500,
    });
    await expect(w.outcome).resolves.toEqual({ kind: 'started' });
  });

  it('nothing in time is silent', async () => {
    const w = watchStart({ begin: () => Promise.resolve(), listen: signs().listen, timeoutMs: 1500 });
    await vi.advanceTimersByTimeAsync(1499);
    let seen: unknown;
    void w.outcome.then((o) => (seen = o));
    await vi.advanceTimersByTimeAsync(0);
    expect(seen).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2);
    expect(seen).toEqual({ kind: 'silent' });
  });

  it('a resolve counts only when asked to', async () => {
    const tts = watchStart({ begin: () => Promise.resolve(), resolvedIsSign: true, timeoutMs: 2000 });
    await expect(tts.outcome).resolves.toEqual({ kind: 'started' });
  });

  it('a throw, a rejection and a failure signal are each "threw", with the message', async () => {
    const a = watchStart({
      begin: () => {
        throw new Error('no mic');
      },
      timeoutMs: 1500,
    });
    await expect(a.outcome).resolves.toMatchObject({ kind: 'threw', message: 'no mic' });
    await expect(a.done).rejects.toThrow('no mic');
    const b = watchStart({ begin: () => Promise.reject(Object.assign(new Error(''), { code: 'not_granted' })), timeoutMs: 1500 });
    await expect(b.outcome).resolves.toEqual({ kind: 'threw', message: 'not_granted', code: 'not_granted' });
    b.done.catch(() => undefined);
    const s = signs();
    const c = watchStart({ begin: () => new Promise(() => undefined), listen: s.listen, timeoutMs: 1500 });
    s.fire({ failed: 'unavailable' });
    await expect(c.outcome).resolves.toMatchObject({ kind: 'threw', message: 'unavailable' });
  });
});

describe('the page flags', () => {
  it('kill once, notify, and the microphone revives on a late sign', () => {
    const fn = vi.fn();
    const off = subscribeFailover(fn);
    const before = failoverState();
    killMic('silent');
    killMic('again');
    expect(micDead()).toBe('silent');
    expect(failoverState()).not.toBe(before);
    expect(fn).toHaveBeenCalledTimes(1);
    reviveMic();
    expect(micDead()).toBeNull();
    killHostVoice('silent');
    expect(hostVoiceDead()).toBe('silent');
    off();
  });
});
