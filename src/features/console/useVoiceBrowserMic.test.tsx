import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { RecognitionLike, RecognitionResultEvent } from '@/lib/claude/browserDictation';
import { setBrowserVoice } from '@/lib/claude/browserVoice';
import { MIC_FAILOVER_NOTE, MIC_START_MS, browserMicDead, resetFailover } from '@/lib/claude/failover';
import { resetVoiceHubs } from '@/lib/claude/voice';
import { CHAT_SILENCE_MS } from './wake';
import { useVoice } from './useVoice';

const w = window as unknown as { claude?: unknown; webkitSpeechRecognition?: unknown };

class Rec implements RecognitionLike {
  static all: Rec[] = [];
  continuous = false;
  interimResults = false;
  lang = '';
  onstart: RecognitionLike['onstart'] = null;
  onresult: RecognitionLike['onresult'] = null;
  onerror: RecognitionLike['onerror'] = null;
  onend: RecognitionLike['onend'] = null;
  constructor() {
    Rec.all.push(this);
  }
  start() {}
  stop() {
    queueMicrotask(() => this.onend?.({}));
  }
  abort() {}
}
const last = () => Rec.all.at(-1)!;

async function render(onUtterance = vi.fn()) {
  const hook = renderHook(() => useVoice({ onUtterance, onLeftover: vi.fn() }));
  await waitFor(() => expect(hook.result.current.canListen).toBe(true));
  vi.useFakeTimers();
  return () => hook.result.current;
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('chronicle.voice.handsFree', 'on');
  Rec.all = [];
  resetVoiceHubs();
  resetFailover();
  setBrowserVoice(null, { unlock: vi.fn(), play: vi.fn() });
  // A phone: the host offers neither dictation nor a voice; the browser has recognition.
  w.claude = { use: async () => null };
  w.webkitSpeechRecognition = Rec;
});
afterEach(() => {
  vi.useRealTimers();
  delete w.claude;
  delete w.webkitSpeechRecognition;
  resetVoiceHubs();
  setBrowserVoice(undefined);
});

describe('useVoice on the browser recognition', () => {
  it('one tap opens a hands-free conversation and a final phrase is sent after the pause', async () => {
    const said = vi.fn();
    const v = await render(said);
    act(() => v().toggle());
    expect(Rec.all).toHaveLength(1);
    expect(v().mode).toBe('chat');
    act(() => last().onstart?.({}));
    expect(v().live).toBe(true);
    act(() =>
      last().onresult?.({ resultIndex: 0, results: [{ isFinal: true, length: 1, 0: { transcript: 'slept seven hours' } }] } as unknown as RecognitionResultEvent),
    );
    await act(() => vi.advanceTimersByTimeAsync(CHAT_SILENCE_MS + 10));
    expect(said).toHaveBeenCalledWith('slept seven hours', 'chat');
    // Still listening for the next thing.
    expect(v().mode).toBe('chat');
    await act(() => vi.advanceTimersByTimeAsync(MIC_START_MS));
    expect(v().canListen).toBe(true);
  });

  it('a refused start falls back to keyboard talk with the fail-over note', async () => {
    const v = await render();
    act(() => v().toggle());
    act(() => last().onerror?.({ error: 'not-allowed' }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(browserMicDead()).toBe('not-allowed');
    expect(v().canListen).toBe(false);
    expect(v().mode).toBe('off');
    expect(v().note).toBe(MIC_FAILOVER_NOTE);
  });
});
