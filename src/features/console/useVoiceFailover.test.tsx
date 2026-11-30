import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { setBrowserVoice, type BrowserVoice, type BrowserVoiceState } from '@/lib/claude/browserVoice';
import { MIC_FAILOVER_NOTE, MIC_START_MS, NO_VOICE_NOTE, TTS_START_MS, micDead, resetFailover } from '@/lib/claude/failover';
import { resetVoiceHubs } from '@/lib/claude/voice';
import { useVoice } from './useVoice';

const g = globalThis as { claude?: unknown };

/** A host whose microphone and voice can be dead in each of the ways seen on phones. */
function host(opts: { mic: 'dead' | 'throws' | 'works'; tts: 'rejects' | 'hangs' | 'works' | 'none' }) {
  let state: ((e: { state: string; reason?: string }) => void) | undefined;
  const dictation = {
    start: vi.fn(async () => {
      if (opts.mic === 'throws') throw Object.assign(new Error('no_gesture'), { code: 'no_gesture' });
      if (opts.mic === 'works') state?.({ state: 'listening' });
    }),
    stop: vi.fn(async () => state?.({ state: 'idle', reason: 'stopped' })),
    onPartial: () => undefined,
    onFinal: () => undefined,
    onState: (fn: typeof state) => void (state = fn),
  };
  const tts = {
    speak: vi.fn(async () => {
      if (opts.tts === 'rejects') throw new Error('not here');
      if (opts.tts === 'hangs') await new Promise(() => undefined);
    }),
    stop: vi.fn(),
    onState: vi.fn(),
  };
  g.claude = { use: async (name: string) => (name === 'dictation' ? dictation : name === 'tts' ? (opts.tts === 'none' ? null : tts) : null) };
  return { dictation, tts, late: () => act(() => state?.({ state: 'listening' })) };
}

function device(works: boolean | null = null) {
  const st: BrowserVoiceState = { works, speaking: false, voices: [], voiceId: null };
  const voice: BrowserVoice = { state: () => st, subscribe: () => () => undefined, unlock: vi.fn(), speak: vi.fn(), cancel: vi.fn(), setVoice: vi.fn() };
  setBrowserVoice(voice, { unlock: vi.fn(), play: vi.fn() });
  return voice;
}

async function render() {
  const hook = renderHook(() => useVoice({ onUtterance: vi.fn(), onLeftover: vi.fn() }));
  await waitFor(() => expect(hook.result.current.canListen).toBe(true));
  await waitFor(() => expect(hook.result.current.hostVoice).toBe(true));
  vi.useFakeTimers();
  return () => hook.result.current;
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('chronicle.voice.handsFree', 'off');
  resetVoiceHubs();
  resetFailover();
});
afterEach(() => {
  vi.useRealTimers();
  delete g.claude;
  setBrowserVoice(undefined);
});

describe('useVoice fail-over, microphone', () => {
  it('a start that shows no sign of listening in 1.5 s gives the microphone up and says what to do', async () => {
    const h = host({ mic: 'dead', tts: 'works' });
    device();
    const v = await render();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(v().canListen).toBe(true);
    act(() => v().toggle());
    expect(h.dictation.start).toHaveBeenCalledTimes(1);
    expect(v().mode).toBe('talk');
    await act(() => vi.advanceTimersByTimeAsync(MIC_START_MS + 10));
    expect(h.dictation.stop).toHaveBeenCalled();
    expect(v().canListen).toBe(false);
    expect(v().mode).toBe('off');
    expect(v().note).toBe(MIC_FAILOVER_NOTE);
    act(() => v().clearNote?.());
    expect(v().note).toBeUndefined();
    // It listened after all, late: the next press may use it again.
    h.late();
    expect(micDead()).toBeNull();
    expect(v().canListen).toBe(true);
  });

  it('a start that throws gives it up too', async () => {
    host({ mic: 'throws', tts: 'works' });
    device();
    const v = await render();
    act(() => v().toggle());
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(v().canListen).toBe(false);
    expect(v().note).toBe(MIC_FAILOVER_NOTE);
  });

  it('a microphone that listens at once stays', async () => {
    host({ mic: 'works', tts: 'works' });
    device();
    const v = await render();
    act(() => v().toggle());
    await act(() => vi.advanceTimersByTimeAsync(MIC_START_MS + 10));
    expect(v().canListen).toBe(true);
    expect(v().mode).toBe('talk');
    expect(v().note).toBeUndefined();
  });
});

describe('useVoice fail-over, voice', () => {
  it('a rejected platform voice hands the piece and the rest to the device voice, for good', async () => {
    const h = host({ mic: 'works', tts: 'rejects' });
    const d = device();
    const v = await render();
    act(() => v().speak('First sentence is long enough here. Second sentence is long enough too.', { id: 1, done: true }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(h.tts.speak).toHaveBeenCalledTimes(1);
    const said = (d.speak as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0] as string);
    expect(said).toEqual(['First sentence is long enough here.', 'Second sentence is long enough too.']);
    expect(v().hostVoice).toBe(false);
    act(() => v().speak('Another answer of some length.', { id: 2, done: true }));
    expect(h.tts.speak).toHaveBeenCalledTimes(1);
    expect((d.speak as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0]).toBe('Another answer of some length.');
    expect(v().voiceNote).toBeUndefined();
  });

  it('a platform voice that never starts falls over after 2 s', async () => {
    const h = host({ mic: 'works', tts: 'hangs' });
    const d = device();
    const v = await render();
    act(() => v().speak('Only one sentence to say here.', { id: 1, done: true }));
    await act(() => vi.advanceTimersByTimeAsync(TTS_START_MS - 100));
    expect(d.speak).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(h.tts.stop).toHaveBeenCalled();
    expect(d.speak).toHaveBeenCalledWith('Only one sentence to say here.', expect.anything());
  });

  it('with no voice at all it says so once and does not claim to speak', async () => {
    host({ mic: 'works', tts: 'none' });
    device(false);
    const hook = renderHook(() => useVoice({ onUtterance: vi.fn(), onLeftover: vi.fn() }));
    await waitFor(() => expect(hook.result.current.canListen).toBe(true));
    expect(hook.result.current.voiceNote).toBeUndefined();
    act(() => hook.result.current.speak('An answer that cannot be read aloud.', { id: 1, done: true }));
    expect(hook.result.current.voiceNote).toBe(NO_VOICE_NOTE);
    expect(hook.result.current.answersSpoken).toBe(false);
    expect(hook.result.current.speaking).toBe(false);
  });
});
