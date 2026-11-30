import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecognitionLike } from '@/lib/claude/browserDictation';
import { browserMicDead, micDead, resetFailover } from '@/lib/claude/failover';
import type { DictationHub } from '@/lib/claude/voice';
import { runVoiceCheck, type VoiceCheckDeps } from './VoiceCheckRun';

class Rec implements RecognitionLike {
  static all: Rec[] = [];
  continuous = false;
  interimResults = false;
  lang = '';
  onstart: RecognitionLike['onstart'] = null;
  onresult: RecognitionLike['onresult'] = null;
  onerror: RecognitionLike['onerror'] = null;
  onend: RecognitionLike['onend'] = null;
  started = 0;
  aborted = 0;
  constructor() {
    Rec.all.push(this);
  }
  start() {
    this.started++;
  }
  stop() {}
  abort() {
    this.aborted++;
  }
}

function deps(over: Partial<VoiceCheckDeps>): VoiceCheckDeps {
  return {
    ua: 'test',
    dictation: null,
    recognition: () => new Rec(),
    tts: null,
    synth: null,
    utter: null,
    field: null,
    activeElement: () => null,
    now: () => Date.now(),
    update: () => undefined,
    ...over,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  Rec.all = [];
  resetFailover();
});
afterEach(() => vi.useRealTimers());

describe('voice check, browser recognition', () => {
  it('starts it inside the tap, reports started, and stops it at once', async () => {
    const run = runVoiceCheck(deps({}));
    const rec = Rec.all[0]!;
    expect(rec.started).toBe(1);
    rec.onstart?.({});
    await vi.runAllTimersAsync();
    const r = await run;
    expect(r.recognition).toMatchObject({ kind: 'started' });
    expect(rec.aborted).toBe(1);
  });

  it('a refusal is reported with its code and flags the page', async () => {
    const run = runVoiceCheck(deps({}));
    Rec.all[0]!.onerror?.({ error: 'not-allowed' });
    await vi.runAllTimersAsync();
    expect((await run).recognition).toEqual({ kind: 'refused', code: 'not-allowed' });
    expect(browserMicDead()).toBe('not-allowed');
    expect(micDead()).toBe('not_granted');
  });

  it('nothing in 1.5 s is reported as silent, without flagging', async () => {
    const run = runVoiceCheck(deps({}));
    await vi.runAllTimersAsync();
    expect((await run).recognition).toEqual({ kind: 'silent' });
    expect(browserMicDead()).toBeNull();
    expect(Rec.all[0]!.aborted).toBe(1);
  });

  it('is never run beside host dictation, and reads absent without the class', async () => {
    const hub: DictationHub = { start: async () => undefined, stop: async () => undefined, subscribe: () => () => undefined };
    const run = runVoiceCheck(deps({ dictation: hub }));
    await vi.runAllTimersAsync();
    expect((await run).recognition).toEqual({ kind: 'skipped' });
    expect(Rec.all).toHaveLength(0);
    const run2 = runVoiceCheck(deps({ recognition: null }));
    await vi.runAllTimersAsync();
    expect((await run2).recognition).toEqual({ kind: 'absent' });
  });
});
