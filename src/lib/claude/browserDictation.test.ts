import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BACKOFF_MS,
  MAX_FAILED_STARTS,
  RESTART_MS,
  RESUME_MS,
  START_GRACE_MS,
  createBrowserDictation,
  recognitionCtor,
  speechLang,
  type RecognitionLike,
  type RecognitionResultEvent,
} from './browserDictation';
import { browserMicDead, micDead, resetFailover } from './failover';
import { getDictationHub, resetVoiceHubs } from './voice';
import { setBrowserVoice } from './browserVoice';

class FakeRec implements RecognitionLike {
  static all: FakeRec[] = [];
  static throwOnStart = false;
  continuous = false;
  interimResults = false;
  lang = '';
  maxAlternatives = 1;
  onstart: RecognitionLike['onstart'] = null;
  onaudiostart: RecognitionLike['onaudiostart'] = null;
  onresult: RecognitionLike['onresult'] = null;
  onerror: RecognitionLike['onerror'] = null;
  onend: RecognitionLike['onend'] = null;
  started = 0;
  stopped = 0;
  aborted = 0;
  constructor() {
    FakeRec.all.push(this);
  }
  start() {
    if (FakeRec.throwOnStart) throw Object.assign(new Error('nope'), { name: 'InvalidStateError' });
    this.started++;
  }
  stop() {
    this.stopped++;
  }
  abort() {
    this.aborted++;
  }
  // Driving it from the test:
  hear() {
    this.onstart?.({});
  }
  results(list: [string, boolean][], resultIndex = 0) {
    const results = list.map(([t, isFinal]) => ({ isFinal, length: 1, 0: { transcript: t } }));
    this.onresult?.({ resultIndex, results } as unknown as RecognitionResultEvent);
  }
  fail(error: string) {
    this.onerror?.({ error });
  }
  end() {
    this.onend?.({});
  }
}

const last = () => FakeRec.all.at(-1)!;

function setup(hold?: { speaking: boolean; fns: Set<() => void> }) {
  const refused: string[] = [];
  const hub = createBrowserDictation({
    Ctor: FakeRec,
    lang: 'en-IN',
    hold: hold ? { speaking: () => hold.speaking, subscribe: (fn) => (hold.fns.add(fn), () => hold.fns.delete(fn)) } : null,
    onRefused: (c) => refused.push(c),
  });
  const log: string[] = [];
  hub.subscribe({
    onPartial: (t) => log.push(`partial:${t}`),
    onFinal: (t) => log.push(`final:${t}`),
    onState: (s, r) => log.push(r ? `${s}:${r}` : s),
  });
  return { hub, log, refused };
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeRec.all = [];
  FakeRec.throwOnStart = false;
  resetFailover();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('browser dictation', () => {
  it('starts at once, continuous with live guesses, and reports listening', async () => {
    const { hub, log } = setup();
    await hub.start();
    const r = last();
    expect(r.started).toBe(1);
    expect([r.continuous, r.interimResults, r.lang]).toEqual([true, true, 'en-IN']);
    r.hear();
    expect(log).toEqual(['starting', 'listening']);
  });

  it('sends a guess, then the final text, once each', async () => {
    const { hub, log } = setup();
    await hub.start();
    const r = last();
    r.hear();
    r.results([['slept', false]]);
    r.results([['slept seven hours', true]]);
    r.results([['slept seven hours', true], ['and gym', false]], 1);
    expect(log.slice(2)).toEqual(['partial:slept', 'final:slept seven hours', 'partial:', 'partial:and gym']);
  });

  it('starts again by itself when recognition ends while open, and sends a guess left unfinished', async () => {
    const { hub, log } = setup();
    await hub.start();
    last().hear();
    last().results([['call mom', false]]);
    last().end();
    expect(log).toContain('final:call mom');
    expect(FakeRec.all).toHaveLength(1);
    vi.advanceTimersByTime(RESTART_MS);
    expect(FakeRec.all).toHaveLength(2);
    expect(last().started).toBe(1);
    expect(log).not.toContain('idle');
  });

  it('gives up after three failed starts in a row, with a backoff between them', async () => {
    const { hub, log } = setup();
    await hub.start();
    for (let i = 1; i < MAX_FAILED_STARTS; i++) {
      last().fail('network');
      last().end();
      vi.advanceTimersByTime(BACKOFF_MS * i - 1);
      expect(FakeRec.all).toHaveLength(i);
      vi.advanceTimersByTime(1);
      expect(FakeRec.all).toHaveLength(i + 1);
    }
    last().end();
    expect(log.at(-1)).toBe('idle:upstream_error');
    vi.advanceTimersByTime(10_000);
    expect(FakeRec.all).toHaveLength(MAX_FAILED_STARTS);
  });

  it('a refusal flags the browser path for the page and ends the session', async () => {
    const { hub, log, refused } = setup();
    await hub.start();
    last().fail('not-allowed');
    expect(refused).toEqual(['not-allowed']);
    expect(log.at(-1)).toBe('idle:not_granted');
    vi.advanceTimersByTime(5000);
    expect(FakeRec.all).toHaveLength(1);
    await expect(hub.start()).rejects.toMatchObject({ code: 'not_granted' });
  });

  it('by default a refusal sets the page flags (browser and microphone)', async () => {
    const hub = createBrowserDictation({ Ctor: FakeRec, lang: 'en-IN' });
    await hub.start();
    last().fail('service-not-allowed');
    expect(browserMicDead()).toBe('service-not-allowed');
    expect(micDead()).toBe('not_granted');
  });

  it('ignores no-speech and aborted', async () => {
    const { hub, log, refused } = setup();
    await hub.start();
    last().hear();
    last().fail('no-speech');
    last().fail('aborted');
    expect(refused).toEqual([]);
    expect(log).toEqual(['starting', 'listening']);
  });

  it('stop really stops: the last words come, idle once, no restart after', async () => {
    const { hub, log } = setup();
    await hub.start();
    const r = last();
    r.hear();
    r.results([['take this', false]]);
    const stopped = hub.stop();
    expect(r.stopped).toBe(1);
    r.end();
    await stopped;
    expect(log.slice(-2)).toEqual(['final:take this', 'idle:stopped']);
    vi.advanceTimersByTime(10_000);
    expect(FakeRec.all).toHaveLength(1);
    expect(hub.isOpen()).toBe(false);
  });

  it('a stop that never ends closes anyway', async () => {
    const { hub, log } = setup();
    await hub.start();
    last().hear();
    const stopped = hub.stop();
    vi.advanceTimersByTime(2000);
    await stopped;
    expect(log.at(-1)).toBe('idle:stopped');
  });

  it('a start that throws rejects, inside the tap', async () => {
    FakeRec.throwOnStart = true;
    const { hub, log } = setup();
    await expect(hub.start()).rejects.toMatchObject({ code: 'InvalidStateError' });
    expect(log).toEqual([]);
    expect(hub.isOpen()).toBe(false);
  });

  it('a start with no sign of listening in the grace time ends the session', async () => {
    const { hub, log } = setup();
    await hub.start();
    vi.advanceTimersByTime(START_GRACE_MS);
    expect(log.at(-1)).toBe('idle:upstream_error');
  });

  it('pauses while the device voice speaks and listens again after', async () => {
    const hold = { speaking: false, fns: new Set<() => void>() };
    const { hub, log } = setup(hold);
    await hub.start();
    const r = last();
    r.hear();
    hold.speaking = true;
    hold.fns.forEach((fn) => fn());
    expect(r.aborted).toBe(1);
    expect(log.at(-1)).toBe('paused');
    r.end();
    vi.advanceTimersByTime(5000);
    expect(FakeRec.all).toHaveLength(1);
    hold.speaking = false;
    hold.fns.forEach((fn) => fn());
    vi.advanceTimersByTime(RESUME_MS);
    expect(FakeRec.all).toHaveLength(2);
    last().hear();
    expect(log.at(-1)).toBe('listening');
  });
});

describe('language and class', () => {
  it('hears English with no region or India as en-IN, else the browser language', () => {
    expect(speechLang('en')).toBe('en-IN');
    expect(speechLang('en-IN')).toBe('en-IN');
    expect(speechLang('en-in')).toBe('en-IN');
    expect(speechLang(undefined)).toBe('en-IN');
    expect(speechLang('en-US')).toBe('en-US');
    expect(speechLang('hi-IN')).toBe('hi-IN');
  });

  it('finds the prefixed class', () => {
    expect(recognitionCtor({ webkitSpeechRecognition: FakeRec })).toBe(FakeRec);
    expect(recognitionCtor({})).toBeNull();
  });
});

describe('which microphone the app gets', () => {
  const w = window as unknown as { claude?: unknown; webkitSpeechRecognition?: unknown };
  beforeEach(() => {
    vi.useRealTimers();
    resetVoiceHubs();
    setBrowserVoice(null);
  });
  afterEach(() => {
    delete w.claude;
    delete w.webkitSpeechRecognition;
    resetVoiceHubs();
    setBrowserVoice(undefined);
  });
  const host = (dictation: unknown) => ({ use: async (n: string) => (n === 'dictation' ? dictation : null) });
  const hostDictation = { start: async () => undefined, stop: async () => undefined, onPartial: () => undefined, onFinal: () => undefined, onState: () => undefined };

  it('the host dictation when it is offered, even with recognition present', async () => {
    w.claude = host(hostDictation);
    w.webkitSpeechRecognition = FakeRec;
    const hub = await getDictationHub();
    expect(hub).not.toBeNull();
    expect(hub!.kind).toBeUndefined();
    await hub!.start();
    expect(FakeRec.all).toHaveLength(0);
  });

  it('the browser recognition when the host offers none', async () => {
    w.claude = host(null);
    w.webkitSpeechRecognition = FakeRec;
    expect((await getDictationHub())?.kind).toBe('browser');
  });

  it('none when the browser has no recognition, or refused it here, or outside the claude.ai build', async () => {
    w.claude = host(null);
    expect(await getDictationHub()).toBeNull();
    resetVoiceHubs();
    w.webkitSpeechRecognition = FakeRec;
    const { killBrowserMic } = await import('./failover');
    killBrowserMic('not-allowed');
    expect(await getDictationHub()).toBeNull();
    resetVoiceHubs();
    resetFailover();
    delete w.claude;
    expect(await getDictationHub()).toBeNull();
  });
});
