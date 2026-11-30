import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { setBrowserVoice, type BrowserVoice, type BrowserVoiceState } from '@/lib/claude/browserVoice';
import { resetVoiceHubs } from '@/lib/claude/voice';
import { CLOSE_MS, useVoice } from './useVoice';
import { AWAKE_MS, CHAT_SILENCE_MS, ECHO_TAIL_MS, SILENCE_MS } from './wake';

const g = globalThis as { claude?: unknown };

/** The platform's microphone and voice, driven by the test. */
function fakeHost() {
  const on: { partial?: (e: { text: string }) => void; final?: (e: { text: string }) => void; state?: (e: { state: string; reason?: string }) => void } = {};
  const dictation = {
    start: vi.fn(async () => on.state?.({ state: 'listening' })),
    stop: vi.fn(async () => on.state?.({ state: 'idle', reason: 'stopped' })),
    onPartial: (fn: typeof on.partial) => void (on.partial = fn),
    onFinal: (fn: typeof on.final) => void (on.final = fn),
    onState: (fn: typeof on.state) => void (on.state = fn),
  };
  const tts = { speak: vi.fn(async () => undefined), stop: vi.fn(), onState: vi.fn() };
  g.claude = { use: async (name: string) => (name === 'dictation' ? dictation : name === 'tts' ? tts : null) };
  return {
    dictation,
    tts,
    on,
    hear: (text: string) => act(() => on.final?.({ text })),
    guess: (text: string) => act(() => on.partial?.({ text })),
    end: (reason: string) => act(() => on.state?.({ state: 'idle', reason })),
    state: (state: string, reason?: string) => act(() => on.state?.({ state, reason })),
    speaking: () => act(() => (tts.onState.mock.calls[0] as unknown as [(e: { state: string }) => void])[0]({ state: 'speaking' })),
  };
}

async function setup() {
  const host = fakeHost();
  const onUtterance = vi.fn();
  const onLeftover = vi.fn();
  const onStop = vi.fn();
  const from = vi.fn();
  const hook = renderHook(() =>
    useVoice({
      onUtterance: (text, f) => {
        onUtterance(text);
        from(f);
      },
      onLeftover,
      onStop,
    }),
  );
  await waitFor(() => expect(hook.result.current.canListen).toBe(true));
  await waitFor(() => expect(hook.result.current.canSpeak).toBe(true));
  vi.useFakeTimers();
  return { ...host, onUtterance, from, onLeftover, onStop, voice: () => hook.result.current };
}

beforeEach(() => {
  localStorage.clear();
  resetVoiceHubs();
});

afterEach(() => {
  vi.useRealTimers();
  delete g.claude;
  setBrowserVoice(undefined);
});

/** The browser's voice, driven by the test: it speaks only when told to. */
function fakeDevice(works: boolean | null = null) {
  let state: BrowserVoiceState = { works, speaking: false, voices: [], voiceId: null };
  const subs = new Set<() => void>();
  const set = (next: Partial<BrowserVoiceState>) => {
    state = { ...state, ...next };
    subs.forEach((fn) => fn());
  };
  const voice: BrowserVoice = {
    state: () => state,
    subscribe: (fn) => {
      subs.add(fn);
      return () => void subs.delete(fn);
    },
    unlock: vi.fn(),
    speak: vi.fn(),
    cancel: vi.fn(() => {
      if (state.speaking) set({ speaking: false });
    }),
    setVoice: vi.fn(),
  };
  const cues = { unlock: vi.fn(), play: vi.fn() };
  setBrowserVoice(voice, cues);
  return {
    voice,
    cues,
    said: () => (voice.speak as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0] as string),
    talking: (on: boolean) => act(() => set(on ? { speaking: true, works: true } : { speaking: false })),
  };
}

const pause = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('useVoice, talk', () => {
  it('opens on a press, sends after a pause and closes the microphone', async () => {
    const t = await setup();
    act(() => t.voice().toggle());
    expect(t.dictation.start).toHaveBeenCalledTimes(1);
    expect(t.voice().mode).toBe('talk');

    t.hear(' slept seven hours');
    t.guess('and');
    t.hear(' and did the gym');
    expect(t.voice().heard).toBe('slept seven hours and did the gym');
    expect(t.onUtterance).not.toHaveBeenCalled();

    await act(() => vi.advanceTimersByTimeAsync(SILENCE_MS + 50));
    expect(t.dictation.stop).toHaveBeenCalled();
    expect(t.onUtterance).toHaveBeenCalledWith('slept seven hours and did the gym');
    expect(t.voice().mode).toBe('off');
    expect(t.voice().heard).toBe('');
  });

  it('a second press sends what was heard at once', async () => {
    const t = await setup();
    act(() => t.voice().toggle());
    t.hear('open the map');
    await act(async () => {
      t.voice().toggle();
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(t.onUtterance).toHaveBeenCalledWith('open the map');
  });

  it('keeps the words in the box when the page is hidden mid-sentence, and says why listening ended', async () => {
    const t = await setup();
    act(() => t.voice().toggle());
    t.hear('half a thought');
    t.end('hidden');
    expect(t.onUtterance).not.toHaveBeenCalled();
    expect(t.onLeftover).toHaveBeenCalledWith('half a thought');
    expect(t.voice().mode).toBe('off');
    expect(t.voice().note).toMatch(/out of view/);
  });

  it('turning on "Hey Claude" mid-sentence keeps the words heard so far in the box, and sends nothing', async () => {
    const t = await setup();
    act(() => t.voice().toggle());
    t.hear('bought groceries');
    act(() => t.voice().toggleWake());
    expect(t.voice().mode).toBe('wake');
    expect(t.onLeftover).toHaveBeenCalledWith('bought groceries');
    expect(t.voice().heard).toBe('');
    await act(() => vi.advanceTimersByTimeAsync(SILENCE_MS + 50));
    expect(t.onUtterance).not.toHaveBeenCalled();
  });

  it('speaks a reply with the chosen voice only while the microphone is closed', async () => {
    const t = await setup();
    act(() => t.voice().speak('Logged.'));
    expect(t.tts.speak).toHaveBeenCalledWith('Logged.', { voice: 'buttery', rate: 1.25 });
    act(() => t.voice().nextVoice());
    act(() => t.voice().toggleWake());
    act(() => t.voice().speak('Not heard.'));
    expect(t.tts.speak).toHaveBeenCalledTimes(1);
    act(() => t.voice().toggleWake());
    act(() => t.voice().setSpeakOn(false));
    act(() => t.voice().speak('Muted.'));
    expect(t.tts.speak).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('chronicle.voice.name')).toBe('airy');
  });
});

describe('useVoice, wake', () => {
  it('ignores everything until "Hey Claude", then takes the command and keeps listening', async () => {
    const t = await setup();
    act(() => t.voice().toggleWake());
    expect(t.voice().mode).toBe('wake');

    t.hear('what a long day that was');
    await act(() => vi.advanceTimersByTimeAsync(SILENCE_MS + 50));
    expect(t.onUtterance).not.toHaveBeenCalled();
    expect(t.voice().heard).toBe('');

    t.guess('hey cloud');
    expect(t.voice().awake).toBe(true);
    t.hear('Hey Claude, log my weight as 71');
    await act(() => vi.advanceTimersByTimeAsync(SILENCE_MS + 50));
    expect(t.onUtterance).toHaveBeenCalledWith('log my weight as 71');
    expect(t.dictation.stop).not.toHaveBeenCalled();
    expect(t.voice().mode).toBe('wake');
    expect(t.voice().awake).toBe(false);
  });

  it('waits for the command when the phrase comes alone, then dozes off again', async () => {
    const t = await setup();
    act(() => t.voice().toggleWake());
    t.hear('Hey Claude.');
    expect(t.voice().awake).toBe(true);
    t.hear(' what do I do now');
    await act(() => vi.advanceTimersByTimeAsync(SILENCE_MS + 50));
    expect(t.onUtterance).toHaveBeenCalledWith('what do I do now');

    t.hear('hey claude');
    await act(() => vi.advanceTimersByTimeAsync(AWAKE_MS + 50));
    expect(t.voice().awake).toBe(false);
    t.hear('this is not for you');
    await act(() => vi.advanceTimersByTimeAsync(SILENCE_MS + 50));
    expect(t.onUtterance).toHaveBeenCalledTimes(1);
  });

  it('ends with a note at the 60 minute limit', async () => {
    const t = await setup();
    act(() => t.voice().toggleWake());
    t.end('time_limit');
    expect(t.voice().mode).toBe('off');
    expect(t.voice().note).toMatch(/60 minutes/);
  });
});

describe('useVoice, review fixes', () => {
  it('does not send a long sentence while words are still arriving', async () => {
    const t = await setup();
    act(() => t.voice().toggle());
    t.hear('slept seven hours');
    await act(() => vi.advanceTimersByTimeAsync(SILENCE_MS - 200));
    t.guess('and then I');
    await act(() => vi.advanceTimersByTimeAsync(SILENCE_MS - 200));
    t.guess('and then I ran five');
    await act(() => vi.advanceTimersByTimeAsync(SILENCE_MS - 200));
    expect(t.onUtterance).not.toHaveBeenCalled();
    expect(t.dictation.stop).not.toHaveBeenCalled();
    // Quiet after the last guess: it closes, and the words that settle while closing go too.
    t.dictation.stop.mockImplementationOnce(async () => {
      t.on.final?.({ text: 'and then I ran five k' });
      t.on.state?.({ state: 'idle', reason: 'stopped' });
    });
    await act(() => vi.advanceTimersByTimeAsync(250));
    expect(t.onUtterance).toHaveBeenCalledWith('slept seven hours and then I ran five k');
  });

  it('sends what was heard even when the microphone never says it stopped', async () => {
    const t = await setup();
    act(() => t.voice().toggle());
    t.hear('open the map');
    t.dictation.stop.mockImplementationOnce(() => new Promise<void>(() => undefined));
    await act(() => vi.advanceTimersByTimeAsync(SILENCE_MS + 50));
    expect(t.onUtterance).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(CLOSE_MS));
    expect(t.onUtterance).toHaveBeenCalledWith('open the map');
    expect(t.voice().mode).toBe('off');
  });

  it('a stop that never reports cannot wedge the microphone', async () => {
    const t = await setup();
    act(() => t.voice().toggleWake());
    t.dictation.stop.mockImplementationOnce(() => new Promise<void>(() => undefined));
    act(() => t.voice().toggleWake());
    expect(t.voice().mode).toBe('off');
    // Still closing: a press does nothing yet.
    act(() => t.voice().toggle());
    expect(t.dictation.start).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(CLOSE_MS + 10));
    act(() => t.voice().toggle());
    expect(t.dictation.start).toHaveBeenCalledTimes(2);
    expect(t.voice().mode).toBe('talk');
  });

  it('ignores the late idle of a session that was stopped before', async () => {
    const t = await setup();
    act(() => t.voice().toggleWake());
    // This stop answers, but its idle comes only after the next session was opened.
    t.dictation.stop.mockImplementationOnce(async () => undefined);
    await act(async () => {
      t.voice().toggleWake();
      await vi.advanceTimersByTimeAsync(10);
    });
    t.dictation.start.mockImplementationOnce(async () => undefined);
    act(() => t.voice().toggle());
    expect(t.voice().mode).toBe('talk');
    t.end('stopped');
    expect(t.voice().mode).toBe('talk');
    t.state('listening');
    t.hear('still here');
    t.end('hidden');
    expect(t.voice().mode).toBe('off');
    expect(t.onLeftover).toHaveBeenCalledWith('still here');
  });

  it('"Hey Claude, stop" stops without asking anything', async () => {
    const t = await setup();
    act(() => t.voice().toggleWake());
    t.hear('Hey Claude, stop.');
    await act(() => vi.advanceTimersByTimeAsync(SILENCE_MS + 50));
    expect(t.onStop).toHaveBeenCalledTimes(1);
    expect(t.onUtterance).not.toHaveBeenCalled();
    t.hear('hey claude');
    t.hear('never mind');
    await act(() => vi.advanceTimersByTimeAsync(SILENCE_MS + 50));
    expect(t.onStop).toHaveBeenCalledTimes(2);
    t.hear('hey claude stop logging my weight');
    await act(() => vi.advanceTimersByTimeAsync(SILENCE_MS + 50));
    expect(t.onUtterance).toHaveBeenCalledWith('stop logging my weight');
    expect(t.voice().mode).toBe('wake');
  });

  it('pressing Speak while Claude speaks stops the voice and opens the microphone in the same press', async () => {
    const t = await setup();
    t.speaking();
    expect(t.voice().speaking).toBe(true);
    act(() => t.voice().toggle());
    expect(t.tts.stop).toHaveBeenCalledTimes(1);
    expect(t.dictation.start).toHaveBeenCalledTimes(1);
    expect(t.tts.stop.mock.invocationCallOrder[0]!).toBeLessThan(t.dictation.start.mock.invocationCallOrder[0]!);
    expect(t.voice().mode).toBe('talk');
  });
});

describe('useVoice, hands-free conversation', () => {
  it('two things said in a row are sent without a second press, and the microphone stays open', async () => {
    const d = fakeDevice();
    const t = await setup();
    expect(t.voice().handsFree).toBe(true);
    act(() => t.voice().toggle());
    expect(t.voice().mode).toBe('chat');
    expect(d.voice.unlock).toHaveBeenCalled();
    t.hear('slept seven hours');
    await pause(CHAT_SILENCE_MS - 100);
    expect(t.onUtterance).not.toHaveBeenCalled();
    await pause(150);
    expect(t.onUtterance).toHaveBeenCalledWith('slept seven hours');
    expect(t.from).toHaveBeenLastCalledWith('chat');
    expect(d.cues.play).toHaveBeenCalledWith('taken');
    t.hear('what do I do now');
    await pause(CHAT_SILENCE_MS + 50);
    expect(t.onUtterance).toHaveBeenLastCalledWith('what do I do now');
    expect(t.dictation.start).toHaveBeenCalledTimes(1);
    expect(t.dictation.stop).not.toHaveBeenCalled();
    expect(t.voice().mode).toBe('chat');
  });

  it('speaks the answer with the device voice sentence by sentence, and drops its echo', async () => {
    const d = fakeDevice();
    const t = await setup();
    act(() => t.voice().toggle());
    expect(t.voice().answersSpoken).toBe(true);
    act(() => t.voice().speak('Seven and a half hours are in. The gym', { done: false, id: 1 }));
    expect(d.said()).toEqual(['Seven and a half hours are in.']);
    d.talking(true);
    t.guess('seven and a half');
    expect(t.voice().heard).toBe('');
    t.hear('Seven and a half hours are in.');
    act(() => t.voice().speak('Seven and a half hours are in. The gym is done for the third time this week.', { done: true, id: 1 }));
    expect(d.said()).toHaveLength(2);
    await pause(CHAT_SILENCE_MS + 50);
    expect(t.onUtterance).not.toHaveBeenCalled();
    d.talking(false);
    expect(d.cues.play).toHaveBeenCalledWith('ready');
    // Just after it stops, the tail of its own voice still comes back.
    t.hear('this week');
    await pause(ECHO_TAIL_MS + 50);
    t.hear('thanks, what next');
    await pause(CHAT_SILENCE_MS + 50);
    expect(t.onUtterance).toHaveBeenCalledTimes(1);
    expect(t.onUtterance).toHaveBeenCalledWith('thanks, what next');
    expect(t.tts.speak).not.toHaveBeenCalled();
  });

  it('"stop" over the voice stops the speech and the answer, and asks nothing', async () => {
    const d = fakeDevice();
    const t = await setup();
    act(() => t.voice().toggle());
    act(() => t.voice().speak('A long answer that goes on and on for a while. And', { done: false, id: 2 }));
    d.talking(true);
    t.hear('stop');
    expect(t.onStop).toHaveBeenCalledTimes(1);
    expect(d.voice.cancel).toHaveBeenCalled();
    expect(t.voice().speaking).toBe(false);
    // The rest of that answer is not spoken.
    act(() => t.voice().speak('A long answer that goes on and on for a while. And more after it.', { done: true, id: 2 }));
    expect(d.said()).toHaveLength(1);
    await pause(CHAT_SILENCE_MS + 50);
    expect(t.onUtterance).not.toHaveBeenCalled();
    expect(t.voice().mode).toBe('chat');
  });

  it('"Hey Claude" with words over the voice stops it and sends the words', async () => {
    const d = fakeDevice();
    const t = await setup();
    act(() => t.voice().toggle());
    d.talking(true);
    t.hear('Hey Claude, actually I ran 5k');
    expect(d.voice.cancel).toHaveBeenCalled();
    expect(t.onUtterance).toHaveBeenCalledWith('actually I ran 5k');
    expect(t.from).toHaveBeenLastCalledWith('chat');
  });

  it('goodbye closes the microphone and sends nothing', async () => {
    fakeDevice();
    const t = await setup();
    act(() => t.voice().toggle());
    t.hear("That's all, thanks");
    await pause(CHAT_SILENCE_MS + 50);
    expect(t.onUtterance).not.toHaveBeenCalled();
    expect(t.dictation.stop).toHaveBeenCalled();
    expect(t.voice().mode).toBe('off');
  });

  it('a second press ends the conversation; words half heard go into the box', async () => {
    fakeDevice();
    const t = await setup();
    act(() => t.voice().toggle());
    t.hear('half a');
    act(() => t.voice().toggle());
    expect(t.dictation.stop).toHaveBeenCalled();
    expect(t.onLeftover).toHaveBeenCalledWith('half a');
    expect(t.onUtterance).not.toHaveBeenCalled();
  });

  it('when the device voice does not work, it keeps listening and the answers are shown', async () => {
    const d = fakeDevice(false);
    const t = await setup();
    act(() => t.voice().toggle());
    expect(t.voice().answersSpoken).toBe(false);
    act(() => t.voice().speak('Shown, not spoken, this answer is.', { id: 3 }));
    expect(d.said()).toEqual([]);
    expect(t.tts.speak).not.toHaveBeenCalled();
    expect(d.cues.play).toHaveBeenCalledWith('ready');
    t.hear('next thing');
    await pause(CHAT_SILENCE_MS + 50);
    expect(t.onUtterance).toHaveBeenCalledWith('next thing');
  });

  it('Sounds off plays nothing', async () => {
    const d = fakeDevice();
    const t = await setup();
    act(() => t.voice().setSounds(false));
    act(() => t.voice().toggle());
    t.hear('one thing');
    await pause(CHAT_SILENCE_MS + 50);
    expect(t.onUtterance).toHaveBeenCalled();
    expect(d.cues.play).not.toHaveBeenCalled();
    expect(localStorage.getItem('chronicle.voice.sounds')).toBe('off');
  });

  it('hands-free off: one press, one thing, the microphone closes, Claude\'s voice answers', async () => {
    const d = fakeDevice();
    const t = await setup();
    act(() => t.voice().setHandsFree(false));
    expect(localStorage.getItem('chronicle.voice.handsFree')).toBe('off');
    act(() => t.voice().toggle());
    expect(t.voice().mode).toBe('talk');
    t.hear('open the map');
    await pause(SILENCE_MS + 50);
    expect(t.dictation.stop).toHaveBeenCalled();
    expect(t.onUtterance).toHaveBeenCalledWith('open the map');
    expect(t.from).toHaveBeenLastCalledWith('talk');
    act(() => t.voice().speak('The map is open on your screen now.', { id: 4 }));
    expect(t.tts.speak).toHaveBeenCalledWith('The map is open on your screen now.', { voice: 'buttery', rate: 1.25 });
    expect(d.said()).toEqual([]);
  });

  it('"Hey Claude" answers are spoken by the device voice too', async () => {
    const d = fakeDevice();
    const t = await setup();
    act(() => t.voice().toggleWake());
    t.hear('hey claude what is next');
    await pause(SILENCE_MS + 50);
    expect(t.from).toHaveBeenLastCalledWith('wake');
    act(() => t.voice().speak('Reading is next, twenty pages at nine.', { id: 5 }));
    expect(d.said()).toEqual(['Reading is next, twenty pages at nine.']);
  });
});

describe('useVoice, speech as it streams', () => {
  it('queues the pieces on Claude\'s voice one after another, and hush empties the queue', async () => {
    const t = await setup();
    const done: (() => void)[] = [];
    t.tts.speak.mockImplementation(() => new Promise<undefined>((r) => done.push(() => r(undefined))));
    act(() => t.voice().speak('The first sentence is long enough. The second', { done: false, id: 7 }));
    expect(t.tts.speak).toHaveBeenCalledTimes(1);
    act(() => t.voice().speak('The first sentence is long enough. The second one comes after it. Third.', { done: true, id: 7 }));
    expect(t.tts.speak).toHaveBeenCalledTimes(1);
    await act(async () => done.shift()!());
    expect(t.tts.speak).toHaveBeenCalledTimes(2);
    expect((t.tts.speak.mock.calls[1] as unknown as [string])[0]).toBe('The second one comes after it.');
    await act(async () => done.shift()!());
    expect((t.tts.speak.mock.calls[2] as unknown as [string])[0]).toBe('Third.');
    act(() => t.voice().speak('Another answer, first part of it here. Second part of it here.', { done: true, id: 8 }));
    act(() => t.voice().hush());
    expect(t.tts.stop).toHaveBeenCalled();
    // The next answer waited behind "Third." and was dropped by the hush: nothing more is said.
    await act(async () => done.shift()!());
    expect(t.tts.speak).toHaveBeenCalledTimes(3);
  });
});

describe('useVoice, voice speed', () => {
  it('reads Fast (1.25) by default in both voices, keeps a new speed and changes what is being read now', async () => {
    const host = fakeHost();
    const setRate = vi.fn();
    (host.tts as unknown as { setRate: typeof setRate }).setRate = setRate;
    const d = fakeDevice(true);
    const hook = renderHook(() => useVoice({ onUtterance: vi.fn(), onLeftover: vi.fn() }));
    await waitFor(() => expect(hook.result.current.hostVoice).toBe(true));
    expect(hook.result.current.rate).toBe(1.25);
    act(() => hook.result.current.speak('Seven hours are in.', { done: true, id: 1 }));
    await waitFor(() => expect(host.tts.speak).toHaveBeenCalledWith('Seven hours are in.', { voice: 'buttery', rate: 1.25 }));
    act(() => hook.result.current.setRate!(1.5));
    expect(setRate).toHaveBeenCalledWith(1.5);
    expect(localStorage.getItem('chronicle.voice.rate')).toBe('1.5');
    expect(hook.result.current.rate).toBe(1.5);
    // A hands-free conversation speaks with the device's voice, at the same speed.
    act(() => hook.result.current.setHandsFree(true));
    act(() => hook.result.current.toggle());
    await waitFor(() => expect(hook.result.current.mode).toBe('chat'));
    act(() => hook.result.current.speak('Logged.', { done: true, id: 2 }));
    expect(d.voice.speak).toHaveBeenCalledWith('Logged.', { rate: 1.5 });
  });

  it('reads a stored speed back', async () => {
    localStorage.setItem('chronicle.voice.rate', '1');
    fakeHost();
    const hook = renderHook(() => useVoice({ onUtterance: vi.fn(), onLeftover: vi.fn() }));
    await waitFor(() => expect(hook.result.current.hostVoice).toBe(true));
    expect(hook.result.current.rate).toBe(1);
  });
});
