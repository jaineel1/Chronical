import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { START_MS, createBrowserVoice, pickDefaultVoice, sentencesOf, type Synth, type SynthUtterance, type SynthVoice } from './browserVoice';

/** A speechSynthesis that the test drives: utterances wait in `queue` until the test starts or ends them. */
function fakeSynth(voices: SynthVoice[] = []) {
  const queue: SynthUtterance[] = [];
  const said: string[] = [];
  const synth: Synth & { cancel: ReturnType<typeof vi.fn> } = {
    speak: (u) => {
      queue.push(u);
      said.push(u.text);
    },
    cancel: vi.fn(() => {
      queue.splice(0).forEach((u) => u.onerror?.({ error: 'interrupted' }));
    }),
    getVoices: () => voices,
  };
  const utter = (text: string): SynthUtterance => ({ text, volume: 1, rate: 1, voice: null, onstart: null, onend: null, onerror: null });
  return {
    synth,
    utter,
    queue,
    said,
    start: () => queue[0]?.onstart?.({}),
    end: () => queue.shift()?.onend?.({}),
  };
}

const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('browser voice', () => {
  it('reads at the rate asked, held to 0.7 to 1.5, and at 1 when none is given', () => {
    const f = fakeSynth();
    const v = createBrowserVoice({ synth: f.synth, utter: f.utter, store: store() });
    v.speak('One.', { rate: 1.25 });
    v.speak('Two.', { rate: 3 });
    v.speak('Three.');
    expect(f.queue.map((u) => u.rate)).toEqual([1.25, 1.5, 1]);
  });

  it('queues one utterance per sentence and says speaking from the events', () => {
    const f = fakeSynth();
    const v = createBrowserVoice({ synth: f.synth, utter: f.utter, store: store() });
    expect(v.state().works).toBeNull();
    v.speak('Seven hours are in. What did you eat?');
    expect(f.said).toEqual(['Seven hours are in.', 'What did you eat?']);
    expect(v.state().speaking).toBe(false);
    f.start();
    expect(v.state()).toMatchObject({ works: true, speaking: true });
    f.end();
    f.start();
    expect(v.state().speaking).toBe(true);
    f.end();
    expect(v.state().speaking).toBe(false);
  });

  it('works is false when nothing starts within about two seconds, and the queue is dropped', () => {
    const f = fakeSynth();
    const v = createBrowserVoice({ synth: f.synth, utter: f.utter, store: store() });
    v.speak('Hello there.');
    vi.advanceTimersByTime(START_MS + 10);
    expect(v.state().works).toBe(false);
    expect(f.synth.cancel).toHaveBeenCalled();
    expect(v.state().speaking).toBe(false);
  });

  it('works is false when an utterance errors before it starts; a cancel is not an error', () => {
    const f = fakeSynth();
    const v = createBrowserVoice({ synth: f.synth, utter: f.utter, store: store() });
    v.speak('One.');
    v.cancel();
    expect(v.state().works).toBeNull();
    v.speak('Two.');
    f.queue[0]!.onerror?.({ error: 'not-allowed' });
    expect(v.state().works).toBe(false);
  });

  it('unlock speaks a silent utterance once, and its start says the voice works', () => {
    const f = fakeSynth();
    const v = createBrowserVoice({ synth: f.synth, utter: f.utter, store: store() });
    v.unlock();
    v.unlock();
    expect(f.queue).toHaveLength(1);
    expect(f.queue[0]!.volume).toBe(0);
    f.start();
    expect(v.state()).toMatchObject({ works: true, speaking: false });
  });

  it('picks a sensible English voice and remembers the player pick', () => {
    const voices: SynthVoice[] = [
      { name: 'Hindi', lang: 'hi-IN', voiceURI: 'hi' },
      { name: 'Daniel', lang: 'en-GB', voiceURI: 'daniel' },
      { name: 'Google US English', lang: 'en-US', voiceURI: 'google' },
      { name: 'Microsoft Aria Online (Natural)', lang: 'en-US', voiceURI: 'aria' },
    ];
    expect(pickDefaultVoice(voices)?.voiceURI).toBe('aria');
    expect(pickDefaultVoice(voices.slice(0, 3))?.voiceURI).toBe('google');
    expect(pickDefaultVoice(voices.slice(0, 2))?.voiceURI).toBe('daniel');
    const s = store();
    const f = fakeSynth(voices);
    const v = createBrowserVoice({ synth: f.synth, utter: f.utter, store: s });
    expect(v.state().voiceId).toBe('aria');
    expect(v.state().voices.map((x) => x.id)).toEqual(['daniel', 'google', 'aria']);
    v.setVoice('daniel');
    const again = createBrowserVoice({ synth: f.synth, utter: f.utter, store: s });
    expect(again.state().voiceId).toBe('daniel');
    again.speak('Hi there.');
    expect(f.queue.at(-1)!.voice?.voiceURI).toBe('daniel');
  });

  it('splits sentences', () => {
    expect(sentencesOf('One. Two? "Three!" four')).toEqual(['One.', 'Two?', '"Three!"', 'four']);
  });
});

describe('browser voice, unlock and cancel', () => {
  it('a cancel right after the unlock (the same press opens the microphone) does not mark the voice as broken', () => {
    vi.useFakeTimers();
    const f = fakeSynth();
    const v = createBrowserVoice({ synth: f.synth, utter: f.utter, store: store() });
    v.unlock();
    v.cancel();
    expect(f.synth.cancel).not.toHaveBeenCalled();
    f.queue[0]!.onerror?.({ error: 'interrupted' });
    vi.advanceTimersByTime(START_MS + 10);
    expect(v.state().works).toBeNull();
    vi.useRealTimers();
  });
});
