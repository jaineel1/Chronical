import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { setHostSaveState } from '@/data/hostSaveState';
import { dayLogRepo, noteRepo, profileRepo, resetAll, routineRepo } from '@/data/repo';
import { DEMO_REPLY_MD } from '@/data/seed';
import type { SampleLimits, SampleMessage, SampleOptions, SampleResult } from '@/lib/claude/host';
import { resetVoiceHubs } from '@/lib/claude/voice';
import { DEFAULT_ROLLOVER_HOUR, todayKey } from '@/lib/dates';
import { CUT_MARKER, parseTalk, serializeTalk } from '@/lib/prompt/talk';
import { addDays } from '@/lib/dates';
import * as commands from './commands';
import {
  CONNECTING_NOTICE,
  EMPTY_NOTICE,
  HELD_NOTICE,
  LETTER_STOPPED_HELD_NOTICE,
  LETTER_STOPPED_NOTICE,
  NIGHT_CUT_NOTICE,
  FILE_JOTS_LINE,
  OFFLINE_ERROR,
  VoiceSessionProvider,
  tooManyPhotosNotice,
} from './session';
import type { PhotoCodec } from './photos';
import { useVoiceSession, type VoiceSession } from './sessionContext';

/** A part with a space at /fake, for "where he is talking from". Its note says what `fakeNote` holds. */
const fakeSpace = vi.hoisted(() => ({ note: 'Goal open: Run a half' as string | Error | undefined, pace: undefined as 'steady' | undefined }));
vi.mock('./parts', async (importOriginal) => {
  const real = await importOriginal<typeof import('./parts')>();
  const fake = {
    id: 'fake',
    shelf: { label: 'Fake' },
    space: {
      path: '/fake',
      label: 'the Fake screen',
      rules: 'Listen first here.',
      get pace() {
        return fakeSpace.pace;
      },
      note: async (pathname: string) => {
        if (fakeSpace.note instanceof Error) throw fakeSpace.note;
        return fakeSpace.note === undefined ? undefined : `${fakeSpace.note} (${pathname})`;
      },
    },
  };
  return { ...real, partSpaceFor: (pathname: string, parts = real.PARTS) => real.partSpaceFor(pathname, [fake, ...parts]) };
});

vi.mock('./commands', async (importOriginal) => {
  const real = await importOriginal<typeof import('./commands')>();
  return { ...real, applyChange: vi.fn(real.applyChange) };
});

const g = globalThis as { claude?: unknown };

/** One call to the fake sampler, answered by the test. */
interface Call {
  input: string | SampleMessage[];
  opts: SampleOptions;
  resolve(text: string): void;
  reject(e: unknown): void;
  tool(name: string): (input: Record<string, unknown>) => unknown;
}

/** A sampler whose answers are deferred promises the test settles; an abort rejects like the host does. */
/** The platform's voice and microphone, for the tests that need them. */
function fakeVoice() {
  const tts = { speak: vi.fn(async (_text: string, _opts?: unknown) => undefined), stop: vi.fn(), onState: vi.fn() };
  const dictation = {
    start: vi.fn(async () => undefined),
    stop: vi.fn(async () => undefined),
    onPartial: vi.fn(),
    onFinal: vi.fn(),
    onState: vi.fn(),
  };
  return { tts, dictation };
}

function fakeSampler(limits: SampleLimits = { tools: { maxCount: 16 } }, voice?: ReturnType<typeof fakeVoice>) {
  const calls: Call[] = [];
  const sample = vi.fn(
    (input: string | SampleMessage[], opts: SampleOptions = {}) =>
      new Promise<SampleResult>((resolve, reject) => {
        opts.signal?.addEventListener('abort', () => reject({ code: 'cancelled', message: 'cancelled' }));
        calls.push({
          input,
          opts,
          resolve: (text) => resolve({ text, truncated: false }),
          reject,
          tool: (name) => (i) => opts.tools!.find((t) => t.name === name)!.execute(i),
        });
      }),
  );
  g.claude = {
    use: async (name: string) =>
      name === 'sample' ? Object.assign(sample, { limits: async () => limits }) : name === 'tts' ? (voice?.tts ?? null) : name === 'dictation' ? (voice?.dictation ?? null) : null,
  };
  return { calls, sample, call: async (n: number) => waitFor(() => calls[n] ?? Promise.reject(new Error(`no call ${n}`))) };
}

let s: VoiceSession;
function Probe() {
  s = useVoiceSession()!;
  return null;
}

async function mount(path = '/') {
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <VoiceSessionProvider>
        <Probe />
      </VoiceSessionProvider>
    </MemoryRouter>,
  );
  await waitFor(() => expect(s.online).toBe(true));
  return view;
}

const date = () => todayKey(DEFAULT_ROLLOVER_HOUR);
async function talk() {
  const note = (await noteRepo.forDate(date())).find((n) => n.kind === 'rant');
  return note ? parseTalk(note.text) : [];
}
const messages = (c: Call) => c.input as SampleMessage[];

beforeEach(async () => {
  await resetAll();
  localStorage.clear();
  resetVoiceHubs();
  vi.mocked(commands.applyChange).mockClear();
  await profileRepo.ensure('Jai');
  await profileRepo.update({ onboardedAt: '2026-11-01T00:00:00.000Z' });
  await routineRepo.create({ name: 'Gym', pillar: 'BODY', subStat: 'Strength', weight: 3, days: [], upside: '', cost: '', streak: 0, shields: 1, archived: false, sortOrder: 0 });
});

afterEach(() => {
  delete g.claude;
});

describe('cutting in', () => {
  it('cuts an answer being written, keeps what was written as a cut turn, and answers the new line with the whole talk', async () => {
    const f = fakeSampler();
    await mount();
    act(() => s.ask('plan my week'));
    const first = await f.call(0);
    act(() => first.opts.onText!({ text: 'Start with Monday, when the lab', delta: '' }));
    await waitFor(() => expect(s.writing).toBe('Start with Monday, when the lab'));
    expect(s.busy).toBe(true);

    act(() => s.ask('wait, Monday is free'));
    expect(first.opts.signal!.aborted).toBe(true);
    const second = await f.call(1);
    const msgs = messages(second);
    expect(msgs.at(-1)).toEqual({ role: 'user', content: 'wait, Monday is free' });
    expect(msgs.at(-2)).toEqual({ role: 'assistant', content: `Start with Monday, when the lab ${CUT_MARKER}` });
    expect(await talk()).toEqual([
      { who: 'you', text: 'plan my week' },
      { who: 'gm', text: 'Start with Monday, when the lab', cut: true },
      { who: 'you', text: 'wait, Monday is free' },
    ]);

    // The cut answer's late words change nothing, and its cancellation is never shown.
    act(() => first.opts.onText!({ text: 'Start with Monday, when the lab runs late', delta: '' }));
    expect(s.writing).toBe('');
    await act(async () => second.resolve('Then Monday it is.'));
    await waitFor(() => expect(s.busy).toBe(false));
    expect(s.error).toBeUndefined();
    expect((await talk()).at(-1)).toEqual({ who: 'gm', text: 'Then Monday it is.' });
    await waitFor(() => expect(s.turns.at(1)?.cut).toBe(true));
  });

  it('keeps no Claude turn when nothing was written yet, and sends the two lines as one', async () => {
    const f = fakeSampler();
    await mount();
    act(() => s.ask('slept seven'));
    const first = await f.call(0);
    act(() => s.ask('and ran'));
    expect(first.opts.signal!.aborted).toBe(true);
    const second = await f.call(1);
    // One message from the player: the game's data, then both lines as one.
    expect(messages(second)).toHaveLength(1);
    expect(messages(second)[0]!.role).toBe('user');
    expect(messages(second)[0]!.content.endsWith('slept seven\n\nand ran')).toBe(true);
    expect(await talk()).toEqual([
      { who: 'you', text: 'slept seven' },
      { who: 'you', text: 'and ran' },
    ]);
    // An answer that arrives after all for the cut ask is dropped.
    await act(async () => first.resolve('late'));
    expect((await talk()).some((t) => t.text === 'late')).toBe(false);
  });

  it('keeps what a tool still running in the cut round kept, tied to its own line', async () => {
    const f = fakeSampler();
    await mount();
    act(() => s.ask('slept seven hours'));
    const first = await f.call(0);
    let running!: Promise<unknown>;
    act(() => {
      running = Promise.resolve(first.tool('log')({ numbers: { sleepHours: 7 } }));
      s.ask('what about the gym');
    });
    await act(async () => void (await running));
    expect((await dayLogRepo.get(date()))?.sleepHours).toBe(7);
    await waitFor(() => expect(s.kept.map((k) => [k.text, k.turn])).toEqual([['Sleep 7 h', 0]]));
    await f.call(1);
  });

  it('stop keeps the words written so far as cut, and Esc stops from anywhere', async () => {
    const f = fakeSampler();
    await mount();
    act(() => s.ask('why do I skip Wednesdays'));
    const first = await f.call(0);
    act(() => first.opts.onText!({ text: 'Two reasons.', delta: '' }));
    act(() => s.stop());
    expect(first.opts.signal!.aborted).toBe(true);
    await waitFor(async () => expect((await talk()).at(-1)).toEqual({ who: 'gm', text: 'Two reasons.', cut: true }));
    expect(s.busy).toBe(false);
    expect(s.error).toBeUndefined();

    act(() => s.ask('again'));
    const second = await f.call(1);
    fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' });
    await waitFor(() => expect(second.opts.signal!.aborted).toBe(true));
    await waitFor(() => expect(s.busy).toBe(false));
  });
});

describe('tonight\'s letter', () => {
  async function startLetter(f: ReturnType<typeof fakeSampler>) {
    act(() => s.ask('send tonight'));
    const first = await f.call(0);
    await act(async () => void (await first.tool('send_night_log')({})));
    await act(async () => first.resolve('Sending it.'));
    const letter = await f.call(1);
    expect(typeof letter.input).toBe('string');
    await waitFor(() => expect(s.night).not.toBeNull());
    return letter;
  }

  it('holds a line said while the letter is written, and sends it when the letter is in', async () => {
    const f = fakeSampler();
    await mount();
    const letter = await startLetter(f);
    act(() => s.ask('one more thing'));
    act(() => s.ask('and another'));
    expect(letter.opts.signal!.aborted).toBe(false);
    expect(s.held).toBe('one more thing and another');
    expect(s.notice).toBe(HELD_NOTICE);
    expect(s.busy).toBe(true);
    expect(f.calls).toHaveLength(2);

    await act(async () => letter.resolve(DEMO_REPLY_MD));
    const next = await f.call(2);
    expect(messages(next).at(-1)!.content).toContain('one more thing and another');
    expect(s.held).toBeNull();
    // The letter's own notice stays up while the held line is answered.
    expect(s.notice).toMatch(/letter|saved/i);
  });

  it('stop cancels the letter and says so', async () => {
    const f = fakeSampler();
    await mount();
    const letter = await startLetter(f);
    act(() => s.stop());
    expect(letter.opts.signal!.aborted).toBe(true);
    expect(s.notice).toBe(LETTER_STOPPED_NOTICE);
    await waitFor(() => expect(s.night).toBeNull());
    expect(s.error).toBeUndefined();
  });
});

describe('failures', () => {
  it('an empty answer after tools filed things is saved as what was filed', async () => {
    const f = fakeSampler();
    await mount();
    act(() => s.ask('slept 7'));
    const c = await f.call(0);
    await act(async () => void (await c.tool('log')({ numbers: { sleepHours: 7 } })));
    await act(async () => c.reject({ code: 'empty_completion', message: 'empty' }));
    await waitFor(async () => expect((await talk()).at(-1)).toEqual({ who: 'gm', text: 'Filed: Sleep 7 h.' }));
    expect(s.error).toBeUndefined();
  });

  it('an empty answer with nothing filed says so plainly and keeps the line', async () => {
    const f = fakeSampler();
    await mount();
    act(() => s.ask('hello'));
    const c = await f.call(0);
    await act(async () => c.reject({ code: 'empty_completion', message: 'empty' }));
    await waitFor(() => expect(s.notice).toBe(EMPTY_NOTICE));
    expect(s.error).toBeUndefined();
    expect(await talk()).toEqual([{ who: 'you', text: 'hello' }]);
  });

  it('without Claude on the page the words go back into the box, after what was typed', async () => {
    await profileRepo.ensure('Jai');
    render(
      <MemoryRouter>
        <VoiceSessionProvider>
          <Probe />
        </VoiceSessionProvider>
      </MemoryRouter>,
    );
    act(() => s.setDraft('half typed'));
    act(() => s.ask('slept seven'));
    expect(s.draft).toBe('half typed slept seven');
    expect(s.error).toBe(OFFLINE_ERROR);
  });
});

describe('pace', () => {
  it('picks per line in auto and remembers a fixed choice', async () => {
    const f = fakeSampler();
    await mount();
    expect(s.effortMode).toBe('auto');
    // The first line of the day is not deep by itself.
    act(() => s.ask('morning'));
    const first = await f.call(0);
    expect(first.opts).toMatchObject({ modelTier: 'default', effort: 'low' });
    expect(first.opts.model).toBeUndefined();
    await act(async () => first.resolve('Morning.'));
    act(() => s.ask('weighed 71.4'));
    const second = await f.call(1);
    // Fast is the default tier with light thinking and the shorter history.
    expect(second.opts).toMatchObject({ modelTier: 'default', effort: 'low' });
    expect(second.opts.model).toBeUndefined();
    expect(s.pace).toBe('quick');
    act(() => s.ask('plan my tomorrow around a 10 am exam'));
    expect((await f.call(2)).opts).toMatchObject({ model: 'claude-opus-5-5', modelTier: 'complex', effort: 'medium' });
    act(() => s.setEffortMode('medium'));
    expect(localStorage.getItem('chronicle.voice.effortMode')).toBe('medium');
    act(() => s.ask('weighed 71.4'));
    expect((await f.call(3)).opts).toMatchObject({ modelTier: 'default', effort: 'low' });
    expect(s.pace).toBe('steady');
  });

  it('the first setup talk thinks high', async () => {
    await routineRepo.listActive().then((rs) => Promise.all(rs.map((r) => routineRepo.update(r.id, { archived: true }))));
    const f = fakeSampler();
    await mount();
    await waitFor(() => expect(s.needsSetup).toBe(true));
    act(() => s.ask('I sleep at 11'));
    expect((await f.call(0)).opts).toMatchObject({ modelTier: 'complex', effort: 'high' });
  });

  it('carries an old "high" over', async () => {
    localStorage.setItem('chronicle.voice.effort', 'high');
    fakeSampler();
    await mount();
    expect(s.effortMode).toBe('high');
    expect(s.effort).toBe('high');
    expect(s.pace).toBe('deep');
  });

  it('"Think deeper" shows after a quick answer and sends its line at the deep pace', async () => {
    const f = fakeSampler();
    await mount();
    act(() => s.ask('weighed 71.4'));
    const c = await f.call(0);
    expect(s.answerPace).toBeNull();
    await act(async () => c.resolve('Logged 71.4.'));
    await waitFor(() => expect(s.answerPace).toBe('quick'));
    act(() => s.thinkDeeper!());
    const deep = await f.call(1);
    expect(deep.opts).toMatchObject({ modelTier: 'complex', effort: 'medium' });
    expect(messages(deep).at(-1)!.content).toBe('Think that through properly.');
    await act(async () => deep.resolve('Here is the longer view.'));
    await waitFor(() => expect(s.writing).toBeNull());
    expect(s.answerPace).toBeNull();
  });
});

describe('proposals', () => {
  async function propose(f: ReturnType<typeof fakeSampler>, changes: Record<string, unknown>[]) {
    act(() => s.ask('set me up'));
    const c = await f.call(0);
    await act(async () => void (await c.tool('propose')({ changes })));
    await act(async () => c.resolve('Shall I?'));
    await waitFor(() => expect(s.pending).toHaveLength(changes.length));
  }

  it('applies a proposal once however often Apply is pressed', async () => {
    const f = fakeSampler();
    await mount();
    await propose(f, [{ kind: 'add_routine', name: 'Read 20 pages', pillar: 'Mind', weight: 2 }]);
    const id = s.pending[0]!.id;
    await act(async () => {
      await Promise.all([s.applyPending(id), s.applyPending(id)]);
    });
    expect(commands.applyChange).toHaveBeenCalledTimes(1);
    expect((await routineRepo.listActive()).filter((r) => r.name === 'Read 20 pages')).toHaveLength(1);
    expect(s.pending).toEqual([]);
  });

  it('puts a proposal back when it cannot be saved', async () => {
    const f = fakeSampler();
    await mount();
    await propose(f, [{ kind: 'add_routine', name: 'Read 20 pages', pillar: 'Mind', weight: 2 }]);
    vi.mocked(commands.applyChange).mockRejectedValueOnce(new Error('disk full'));
    await act(async () => s.applyPending(s.pending[0]!.id));
    expect(s.pending).toHaveLength(1);
    expect(s.error).toMatch(/disk full/);
  });

  it('applies all in order, keeps any that failed, and drops all', async () => {
    const f = fakeSampler();
    await mount();
    await propose(f, [
      { kind: 'add_routine', name: 'Read 20 pages', pillar: 'Mind', weight: 2 },
      { kind: 'add_routine', name: 'Stretch', pillar: 'Body', weight: 1 },
      { kind: 'add_routine', name: 'Walk', pillar: 'Body', weight: 1 },
    ]);
    const [, second] = s.pending;
    vi.mocked(commands.applyChange).mockImplementation(async (c, d) => {
      if (c.kind === 'add_routine' && c.name === 'Stretch') throw new Error('no');
      const real = await vi.importActual<typeof import('./commands')>('./commands');
      return real.applyChange(c, d);
    });
    await act(async () => s.applyAllPending());
    vi.mocked(commands.applyChange).mockReset();
    expect((await routineRepo.listActive()).map((r) => r.name)).toEqual(['Gym', 'Read 20 pages', 'Walk']);
    expect(s.pending.map((p) => p.id)).toEqual([second!.id]);
    expect(s.error).toMatch(/Stretch/);
    act(() => s.dropAllPending());
    expect(s.pending).toEqual([]);
  });

  it('survive a reload, and a yes in the first message after it applies them', async () => {
    const f = fakeSampler();
    const view = await mount();
    await propose(f, [{ kind: 'add_routine', name: 'Read 20 pages', pillar: 'Mind', weight: 2 }]);
    const summary = s.pending[0]!.summary;
    view.unmount();

    const g2 = fakeSampler();
    await mount();
    await waitFor(() => expect(s.pending.map((p) => p.summary)).toEqual([summary]));
    act(() => s.ask('yes'));
    const c = await g2.call(0);
    expect(messages(c)[0]!.content).toContain(`1. ${summary}`);
    await act(async () => void (await c.tool('decide')({ apply: [1] })));
    expect((await routineRepo.listActive()).map((r) => r.name)).toContain('Read 20 pages');
    await waitFor(() => expect(s.pending).toEqual([]));
    expect(localStorage.getItem('chronicle.voice.pending')).toBeNull();
  });
});

describe('setup', () => {
  it('needs setup once fresh start has archived the routines and parked the goals', async () => {
    fakeSampler();
    await mount();
    await waitFor(() => expect(s.needsSetup).toBe(false));
    let r!: { routines: number; goals: number };
    await act(async () => {
      r = await s.freshStart();
    });
    expect(r).toEqual({ routines: 1, goals: 0 });
    await waitFor(() => expect(s.needsSetup).toBe(true));
    expect((await routineRepo.listActive())).toEqual([]);
  });
});

describe('review fixes', () => {
  /** Holds the next write of a Claude turn to the talk note until `release` is called. */
  function holdReplySave() {
    const real = noteRepo.revise.bind(noteRepo);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let held = false;
    const spy = vi.spyOn(noteRepo, 'revise').mockImplementation(async (...args: Parameters<typeof noteRepo.revise>) => {
      const opts = args[4] as { create?: boolean } | undefined;
      if (!held && opts?.create === false) {
        held = true;
        await gate;
      }
      return real(...args);
    });
    return { release: () => release(), restore: () => spy.mockRestore(), wasHeld: () => held };
  }

  it('S1: a cut round that had asked for the letter says the log was not sent, and sends nothing', async () => {
    const f = fakeSampler();
    await mount();
    act(() => s.ask('send tonight'));
    const first = await f.call(0);
    await act(async () => void (await first.tool('send_night_log')({})));
    act(() => s.ask('actually one more thing'));
    expect(first.opts.signal!.aborted).toBe(true);
    await waitFor(() => expect(s.notice).toBe(NIGHT_CUT_NOTICE));
    const second = await f.call(1);
    await act(async () => second.resolve('Tell me.'));
    await waitFor(() => expect(s.busy).toBe(false));
    expect(f.calls).toHaveLength(2);
    expect(s.night).toBeNull();
  });

  it('S1: Stop on a round that had asked for the letter says so too', async () => {
    const f = fakeSampler();
    await mount();
    act(() => s.ask('send tonight'));
    const first = await f.call(0);
    await act(async () => void (await first.tool('send_night_log')({})));
    act(() => s.stop());
    await waitFor(() => expect(s.notice).toBe(NIGHT_CUT_NOTICE));
    expect(f.calls).toHaveLength(1);
  });

  it('S1 and S2: a line asked while the finished reply is saved takes over: the old reply is not spoken and sends no letter', async () => {
    const voice = fakeVoice();
    const f = fakeSampler(undefined, voice);
    await mount();
    await waitFor(() => expect(s.voice.canSpeak).toBe(true));
    act(() => s.ask('send tonight'));
    const first = await f.call(0);
    await act(async () => void (await first.tool('send_night_log')({})));
    const hold = holdReplySave();
    await act(async () => first.resolve('Sending it now.'));
    await waitFor(() => expect(hold.wasHeld()).toBe(true));
    act(() => s.ask('wait'));
    // The new line's own save waits behind the reply's, as every write to the talk does.
    hold.release();
    const second = await f.call(1);
    await waitFor(async () => expect((await talk()).some((t) => t.text === 'Sending it now.')).toBe(true));
    await waitFor(() => expect(s.notice).toBe(NIGHT_CUT_NOTICE));
    hold.restore();
    // The new ask is still being written, and the old reply was never spoken.
    expect(s.writing).toBe('');
    expect(voice.tts.speak).not.toHaveBeenCalled();
    await act(async () => second.resolve('Waiting.'));
    await waitFor(() => expect(voice.tts.speak).toHaveBeenCalledTimes(1));
    expect(voice.tts.speak.mock.calls[0]![0]).toBe('Waiting.');
    expect(f.calls).toHaveLength(2);
  });

  it('S3: Stop during the letter puts the held line back into the box and does not send it', async () => {
    const f = fakeSampler();
    await mount();
    act(() => s.ask('send tonight'));
    const first = await f.call(0);
    await act(async () => void (await first.tool('send_night_log')({})));
    await act(async () => first.resolve('Sending it.'));
    const letter = await f.call(1);
    await waitFor(() => expect(s.night).not.toBeNull());
    act(() => s.ask('one more thing'));
    expect(s.held).toBe('one more thing');
    act(() => s.setDraft('typed after'));
    act(() => s.stop());
    expect(letter.opts.signal!.aborted).toBe(true);
    expect(s.held).toBeNull();
    expect(s.draft).toBe('one more thing typed after');
    expect(s.notice).toBe(LETTER_STOPPED_HELD_NOTICE);
    await waitFor(() => expect(s.night).toBeNull());
    await new Promise((r) => setTimeout(r, 20));
    expect(f.calls).toHaveLength(2);
  });

  it('S4: a line whose save fails goes back into the box and says so', async () => {
    const f = fakeSampler();
    await mount();
    const spy = vi.spyOn(noteRepo, 'revise').mockRejectedValueOnce(new Error('disk full'));
    act(() => s.ask('slept seven'));
    await waitFor(() => expect(s.error).toMatch(/could not be saved \(disk full\).*back in the box/));
    spy.mockRestore();
    expect(s.draft).toBe('slept seven');
    expect(s.busy).toBe(false);
    expect(f.calls).toHaveLength(0);
  });

  it('S5: a line said right after the rollover goes to the new day, even before the clock ticks', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 10, 26, 3, 59, 30));
      const f = fakeSampler();
      await mount();
      expect(s.date).toBe('2026-11-25');
      vi.setSystemTime(new Date(2026, 10, 26, 4, 0, 30));
      act(() => s.ask('woke up early'));
      await f.call(0);
      expect((await noteRepo.forDate('2026-11-26')).some((n) => n.text.includes('woke up early'))).toBe(true);
      expect((await noteRepo.forDate('2026-11-25')).some((n) => n.text.includes('woke up early'))).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('S7: Esc in a field that uses Esc, or an Esc something else took, does not stop; Esc in the composer does', async () => {
    const f = fakeSampler();
    await mount();
    act(() => s.ask('plan my week'));
    const c = await f.call(0);
    const field = document.createElement('input');
    document.body.appendChild(field);
    fireEvent.keyDown(field, { key: 'Escape', code: 'Escape' });
    // A sheet listening on the window after the session takes this one.
    const sheet = (e: KeyboardEvent) => e.preventDefault();
    window.addEventListener('keydown', sheet);
    fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' });
    window.removeEventListener('keydown', sheet);
    await new Promise((r) => setTimeout(r, 20));
    expect(c.opts.signal!.aborted).toBe(false);
    field.remove();

    const composer = document.createElement('textarea');
    composer.setAttribute('data-testid', 'voice-text');
    document.body.appendChild(composer);
    fireEvent.keyDown(composer, { key: 'Escape', code: 'Escape' });
    await waitFor(() => expect(c.opts.signal!.aborted).toBe(true));
    composer.remove();
  });

  it('S8: Space opens the microphone in the game, not on the onboarding or before onboarding', async () => {
    setHostSaveState({ boot: 'ready' });
    const voice = fakeVoice();
    fakeSampler(undefined, voice);
    const view = await mount('/onboarding');
    await waitFor(() => expect(s.voice.canListen).toBe(true));
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    expect(voice.dictation.start).not.toHaveBeenCalled();
    view.unmount();

    await profileRepo.update({ onboardedAt: undefined });
    const second = await mount('/');
    await waitFor(() => expect(s.voice.canListen).toBe(true));
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    expect(voice.dictation.start).not.toHaveBeenCalled();
    second.unmount();

    await profileRepo.update({ onboardedAt: '2026-11-01T00:00:00.000Z' });
    await mount('/');
    await waitFor(() => expect(s.voice.canListen).toBe(true));
    await new Promise((r) => setTimeout(r, 20));
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    expect(voice.dictation.start).toHaveBeenCalledTimes(1);
  });

  it('S9: a line said before the host answers waits for it, then goes to Claude', async () => {
    let grant!: () => void;
    const granted = new Promise<void>((r) => (grant = r));
    const f = fakeSampler();
    const inner = g.claude as { use: (n: string) => Promise<unknown> };
    g.claude = {
      use: async (n: string) => {
        if (n === 'sample') await granted;
        return inner.use(n);
      },
    };
    render(
      <MemoryRouter>
        <VoiceSessionProvider>
          <Probe />
        </VoiceSessionProvider>
      </MemoryRouter>,
    );
    act(() => s.ask('slept seven'));
    expect(s.notice).toBe(CONNECTING_NOTICE);
    expect(s.error).toBeUndefined();
    expect(f.calls).toHaveLength(0);
    grant();
    const c = await f.call(0);
    expect(messages(c).at(-1)!.content.endsWith('slept seven')).toBe(true);
    expect(s.notice).toBeUndefined();
  });

  it('S9: when the host answers that Claude is not here, the held line goes back into the box', async () => {
    let answer!: () => void;
    const answered = new Promise<void>((r) => (answer = r));
    g.claude = {
      use: async () => {
        await answered;
        return null;
      },
    };
    render(
      <MemoryRouter>
        <VoiceSessionProvider>
          <Probe />
        </VoiceSessionProvider>
      </MemoryRouter>,
    );
    act(() => s.ask('slept seven'));
    expect(s.notice).toBe(CONNECTING_NOTICE);
    answer();
    await waitFor(() => expect(s.error).toBe(OFFLINE_ERROR));
    expect(s.draft).toBe('slept seven');
    expect(s.notice).toBeUndefined();
  });
});

describe('clear chat', () => {
  it('empties the talk on screen and what goes to Claude, keeps the words in the note, keeps proposals answerable', async () => {
    const f = fakeSampler();
    await mount();
    act(() => s.ask('set me up'));
    const c = await f.call(0);
    await act(async () => void (await c.tool('log')({ numbers: { waterL: 2 } })));
    await act(async () => void (await c.tool('propose')({ changes: [{ kind: 'add_routine', name: 'Read 20 pages', pillar: 'Mind', weight: 2 }] })));
    await act(async () => c.resolve('Two litres are in. Shall I add reading?'));
    await waitFor(() => expect(s.turns).toHaveLength(2));
    expect(s.kept.length).toBeGreaterThan(0);

    await act(() => s.clearTalk());
    await waitFor(() => expect(s.turns).toEqual([]));
    expect(s.kept).toEqual([]);
    expect(s.pending).toHaveLength(1);
    const note = (await noteRepo.forDate(date())).find((n) => n.kind === 'rant')!;
    expect(note.text).toContain('set me up');
    expect(note.text).toMatch(/\[talk cleared \d{2}:\d{2}\]$/);

    act(() => s.ask('yes'));
    const d = await f.call(1);
    expect(messages(d)).toHaveLength(1);
    expect(messages(d)[0]!.content.endsWith('yes')).toBe(true);
    expect(messages(d)[0]!.content).not.toContain('Shall I add reading?');
    // The proposal's turn is earlier than this line, so the yes applies it.
    await act(async () => void (await d.tool('decide')({ yes: true })));
    expect((await routineRepo.listActive()).some((r) => r.name === 'Read 20 pages')).toBe(true);
    expect(s.pending).toEqual([]);
    await act(async () => d.resolve('Reading is in.'));
    await waitFor(() => expect(s.turns).toHaveLength(2));
    expect(s.turns[0]).toEqual({ who: 'you', text: 'yes' });
  });

  it('stops an answer being written', async () => {
    const f = fakeSampler();
    await mount();
    act(() => s.ask('tell me a long thing'));
    const c = await f.call(0);
    await act(() => s.clearTalk());
    expect(c.opts.signal!.aborted).toBe(true);
    expect(s.writing).toBeNull();
  });
});

describe('voice lines', () => {
  it('a line said in a conversation is quick in auto; typed, the same line is steady', async () => {
    const f = fakeSampler();
    await mount();
    act(() => s.ask('why do I keep skipping the gym', { byVoice: true }));
    const said = await f.call(0);
    expect(said.opts).toMatchObject({ modelTier: 'default', effort: 'low' });
    expect(s.pace).toBe('quick');
    act(() => s.ask('why do I keep skipping the gym'));
    expect((await f.call(1)).opts).toMatchObject({ modelTier: 'default', effort: 'low' });
    expect(s.pace).toBe('steady');
    act(() => s.ask('plan my week', { byVoice: true }));
    expect((await f.call(2)).opts.modelTier).toBe('default');
  });

  it('speaks the answer sentence by sentence as it streams', async () => {
    const voice = fakeVoice();
    const f = fakeSampler(undefined, voice);
    await mount();
    await waitFor(() => expect(s.voice.canSpeak).toBe(true));
    act(() => s.ask('how was my week'));
    const c = await f.call(0);
    act(() => c.opts.onText!({ text: 'Your week was steady on sleep. Gym', delta: '' }));
    await waitFor(() => expect(voice.tts.speak).toHaveBeenCalledTimes(1));
    expect(voice.tts.speak.mock.calls[0]![0]).toBe('Your week was steady on sleep.');
    await act(async () => c.resolve('Your week was steady on sleep. Gym was three of four.'));
    await waitFor(() => expect(voice.tts.speak).toHaveBeenCalledTimes(2));
    expect(voice.tts.speak.mock.calls[1]![0]).toBe('Gym was three of four.');
  });
});

describe('photos', () => {
  const WITH_IMAGES: SampleLimits = { tools: { maxCount: 16 }, images: { maxCount: 2, maxInputBytes: 5_000_000, mediaTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] } };
  const codec: PhotoCodec = {
    decode: async (b) => {
      if ((b as File).name === 'broken.png') throw new Error('no');
      return { width: 3200, height: 2400 };
    },
    toBlob: async (_i, w, h) => new Blob([`${w}x${h}`], { type: 'image/jpeg' }),
    toDataUrl: (_i, w) => `data:image/jpeg;base64,${w}`,
  };
  async function mountWith() {
    render(
      <MemoryRouter>
        <VoiceSessionProvider photoCodec={codec}>
          <Probe />
        </VoiceSessionProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(s.photos.can).toBe(true));
  }
  const png = (name = 'meal.png') => new File(['x'], name, { type: 'image/png' });

  it('reads the capability from limits, and none when limits has no images', async () => {
    fakeSampler(WITH_IMAGES);
    await mountWith();
    expect(s.photos).toEqual({ can: true, max: 2, accept: 'image/jpeg,image/png,image/webp,image/gif' });
    delete g.claude;
    fakeSampler();
    await mount();
    await waitFor(() => expect(s.canAct).toBe(true));
    expect(s.photos.can).toBe(false);
  });

  it('sends the photos with their own line only, and a later line carries none', async () => {
    const f = fakeSampler(WITH_IMAGES);
    await mountWith();
    const photo = new Blob(['p'], { type: 'image/jpeg' });
    act(() => s.ask('What is in this meal?', { images: [photo], photoIds: ['meal01'] }));
    const c0 = await f.call(0);
    expect(c0.opts.images).toEqual([photo]);
    expect(messages(c0).at(-1)!.content.endsWith('What is in this meal?')).toBe(true);
    await waitFor(() => expect(s.looking).toBe(true));
    await act(async () => c0.resolve('Rice and dal, about 18 g protein.'));
    await waitFor(async () => expect((await talk())[1]?.who).toBe('gm'));
    expect((await talk())[0]).toEqual({ who: 'you', text: 'What is in this meal?', photos: ['meal01'] });
    act(() => s.ask('And the dal?'));
    const c1 = await f.call(1);
    expect(c1.opts.images).toBeUndefined();
    expect(messages(c1)[0]!.content.endsWith('What is in this meal? (with a photo)')).toBe(true);
  });

  it('a line with photos cut by a new line does not carry them on; photos with no words still make a line', async () => {
    const f = fakeSampler(WITH_IMAGES);
    await mountWith();
    act(() => s.ask('', { images: [new Blob(['a']), new Blob(['b'])], photoIds: ['a1', 'b2'] }));
    const c0 = await f.call(0);
    expect(c0.opts.images).toHaveLength(2);
    await waitFor(async () => expect((await talk())[0]).toEqual({ who: 'you', text: 'Here are 2 photos.', photos: ['a1', 'b2'] }));
    act(() => s.ask('never mind'));
    const c1 = await f.call(1);
    expect(c1.opts.images).toBeUndefined();
    expect(messages(c1).at(-1)!.content).toContain('Here are 2 photos. (with 2 photos)');
  });

  it('shows the two image rejections and keeps the words in the talk', async () => {
    const f = fakeSampler(WITH_IMAGES);
    await mountWith();
    act(() => s.ask('Is this label ok?', { images: [new Blob(['x'])] }));
    await act(async () => (await f.call(0)).reject({ code: 'image_rejected', message: 'bad' }));
    await waitFor(() => expect(s.error).toBe('Claude could not take that photo. Use a JPEG or PNG, or a smaller one.'));
    expect((await talk())[0]!.text).toBe('Is this label ok?');
    act(() => s.ask('Try this one', { images: [new Blob(['y'])] }));
    await act(async () => (await f.call(1)).reject({ code: 'images_unavailable', message: 'no' }));
    await waitFor(() => expect(s.error).toBe('This view cannot send photos to Claude. Send the words without the photo.'));
    expect(s.photos.can).toBe(false);
    expect((await talk()).map((t) => t.text)).toEqual(['Is this label ok?', 'Try this one']);
  });

  it('attaches up to the maximum and says so, skips what cannot be read, and the next said line takes them', async () => {
    const f = fakeSampler(WITH_IMAGES);
    await mountWith();
    await act(async () => s.attach([png('a.png'), png('b.png'), png('c.png')]));
    expect(s.attached).toHaveLength(2);
    expect(s.notice).toBe(tooManyPhotosNotice(2));
    expect(s.attached[0]!.thumb).toBe('data:image/jpeg;base64,256');
    act(() => s.detach(s.attached[1]!.id));
    await act(async () => s.attach([png('broken.png')]));
    expect(s.attached).toHaveLength(1);
    expect(s.error).toMatch(/could not be opened as a photo/);
    const id = s.attached[0]!.id;
    act(() => s.ask('what is this', { images: s.attached.map((p) => p.blob), photoIds: [id] }));
    const c = await f.call(0);
    expect((c.opts.images as Blob[])[0]!.size).toBeGreaterThan(0);
    expect(s.attached).toHaveLength(0);
    expect(localStorage.getItem('chronicle.console.photoThumbs')).toContain(id);
  });
});

describe('jot', () => {
  it('keeps lines without a call, counts them, and sends them all with the next line', async () => {
    const f = fakeSampler();
    await mount();
    await act(async () => void (await s.jot!('lunch 2 roti dal')));
    await act(async () => void (await s.jot!('bench 70 6 6 5')));
    await waitFor(() => expect(s.toFile).toBe(2));
    expect(f.sample).not.toHaveBeenCalled();
    expect(await talk()).toEqual([
      { who: 'you', text: 'lunch 2 roti dal', jot: true },
      { who: 'you', text: 'bench 70 6 6 5', jot: true },
    ]);
    act(() => s.ask('how is my week'));
    const c = await f.call(0);
    const last = messages(c).at(-1)!.content;
    expect(last).toContain('[jotted] lunch 2 roti dal\n\n[jotted] bench 70 6 6 5\n\nhow is my week');
    expect(messages(c)[0]!.content).toContain('## Lines they jotted');
    await act(async () => c.resolve('Filed both.'));
    await waitFor(() => expect(s.toFile).toBe(0));
  });

  it('a line jotted while an answer is written stays unfiled after the answer', async () => {
    const f = fakeSampler();
    await mount();
    act(() => s.ask('plan my day'));
    const c = await f.call(0);
    await act(async () => void (await s.jot!('water 2 L')));
    await act(async () => c.resolve('Here is the plan.'));
    await waitFor(() => expect(s.busy).toBe(false));
    expect((await talk()).map((t) => t.text)).toEqual(['plan my day', 'Here is the plan.', 'water 2 L']);
    await waitFor(() => expect(s.toFile).toBe(1));
  });

  it('File now sends its line', async () => {
    const f = fakeSampler();
    await mount();
    await act(async () => void (await s.jot!('invoice by Friday')));
    act(() => s.fileJots!());
    const c = await f.call(0);
    expect(messages(c).at(-1)!.content).toContain(`[jotted] invoice by Friday\n\n${FILE_JOTS_LINE}`);
  });

  it("carries yesterday's unfiled jots into the first message of the day, and only until Claude answers", async () => {
    const f = fakeSampler();
    const yesterday = addDays(date(), -1);
    await noteRepo.add(yesterday, 'rant', serializeTalk([{ who: 'you', text: 'hi' }, { who: 'gm', text: 'hello' }, { who: 'you', text: 'call the bank', jot: true }]));
    await mount();
    await waitFor(() => expect(s.toFile).toBe(1));
    act(() => s.ask('morning'));
    const c = await f.call(0);
    const first = messages(c)[0]!.content;
    expect(first).toContain('and not filed yet:\n[jotted] call the bank');
    expect(first.indexOf('call the bank')).toBeLessThan(first.lastIndexOf('morning'));
    await act(async () => c.resolve('Filed.'));
    await waitFor(() => expect(s.toFile).toBe(0));
    act(() => s.ask('next'));
    const d = await f.call(1);
    expect(messages(d).map((m) => m.content).join('\n')).not.toContain('[jotted] call the bank');
  });

  it('offers to keep a line as a jot when Claude is at its limit, and does it', async () => {
    const f = fakeSampler();
    await mount();
    act(() => s.ask('slept 6'));
    const c = await f.call(0);
    await act(async () => c.reject({ code: 'rate_limited', message: 'limit' }));
    await waitFor(() => expect(s.canJotFailed).toBe(true));
    await act(async () => s.keepAsJot!());
    expect(await talk()).toEqual([{ who: 'you', text: 'slept 6', jot: true }]);
    await waitFor(() => expect(s.toFile).toBe(1));
    expect(s.canJotFailed).toBe(false);
  });
});

describe('one round for something to log', () => {
  const first = (c: Call) => messages(c)[0]!.content;

  it('ends the answer when the first round is clean and a sentence has streamed: saved, not cut', async () => {
    const f = fakeSampler();
    await mount();
    act(() => s.ask('weighed 71.4'));
    const c = await f.call(0);
    expect(first(c)).toContain('write your short reply FIRST');
    act(() => c.opts.onText!({ text: 'Logged 71.4 kg.', delta: '' }));
    await act(async () => {
      await c.tool('log')({ numbers: { weightKg: 71.4 } });
    });
    await waitFor(() => expect(c.opts.signal!.aborted).toBe(true));
    await waitFor(() => expect(s.writing).toBeNull());
    expect((await talk()).at(-1)).toEqual({ who: 'gm', text: 'Logged 71.4 kg.' });
    expect(s.answeredBy).toBe('the default tier');
    expect(s.error).toBeUndefined();
    expect(s.answerPace).toBe('quick');
    expect((await dayLogRepo.get(date()))?.weightKg).toBe(71.4);
  });

  it('lets the next round run when no sentence has ended yet', async () => {
    const f = fakeSampler();
    await mount();
    act(() => s.ask('weighed 71.4'));
    const c = await f.call(0);
    act(() => c.opts.onText!({ text: 'Logging', delta: '' }));
    await act(async () => {
      await c.tool('log')({ numbers: { weightKg: 71.4 } });
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(c.opts.signal!.aborted).toBe(false);
    await act(async () => c.resolve('Logged 71.4 kg.'));
    expect((await talk()).at(-1)).toEqual({ who: 'gm', text: 'Logged 71.4 kg.' });
  });

  it('lets the next round run after a problem, a thrown call, or look', async () => {
    const f = fakeSampler();
    await mount();
    const cases: [string, Record<string, unknown>][] = [
      ['log', { numbers: { weightKg: 71.4 }, routines: [{ name: 'Swimming', done: true }] }],
      ['log', {}],
      ['look', { what: 'day', date: date() }],
    ];
    for (const [i, [tool, input]] of cases.entries()) {
      act(() => s.ask('weighed 71.4'));
      const c = await f.call(i);
      act(() => c.opts.onText!({ text: 'Logged.', delta: '' }));
      await act(async () => {
        await Promise.resolve(c.tool(tool)(input)).catch(() => undefined);
        await new Promise((r) => setTimeout(r, 20));
      });
      expect(c.opts.signal!.aborted, tool).toBe(false);
      await act(async () => c.resolve('Done.'));
    }
  });

  it('counts every call of the round: one clean and one with a problem is not clean', async () => {
    const f = fakeSampler();
    await mount();
    act(() => s.ask('weighed 71.4'));
    const c = await f.call(0);
    act(() => c.opts.onText!({ text: 'Logged both.', delta: '' }));
    await act(async () => {
      await Promise.all([c.tool('log')({ numbers: { weightKg: 71.4 } }), Promise.resolve(c.tool('remember')({ facts: [{ label: 'x' }] })).catch(() => undefined)]);
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(c.opts.signal!.aborted).toBe(false);
    await act(async () => c.resolve('Logged the weight; the fact needs a sentence.'));
  });

  it('never ends early at the deep pace', async () => {
    const f = fakeSampler();
    await mount();
    act(() => s.ask('weighed 71.4', { pace: 'deep' }));
    const c = await f.call(0);
    expect(first(c)).toContain('Make every tool call first, then answer');
    act(() => c.opts.onText!({ text: 'Logged.', delta: '' }));
    await act(async () => {
      await c.tool('log')({ numbers: { weightKg: 71.4 } });
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(c.opts.signal!.aborted).toBe(false);
  });
});

describe('where he is talking from', () => {
  beforeEach(() => {
    fakeSpace.note = 'Goal open: Run a half';
    fakeSpace.pace = undefined;
  });
  const first = (c: Call) => messages(c)[0]!.content;

  it('on the space, the prompt names the place, its rules and its note', async () => {
    const f = fakeSampler();
    await mount('/fake/goal-1');
    act(() => s.ask('what should I change'));
    const md = first(await f.call(0));
    expect(md).toContain('## Where he is talking from\nHe is on the Fake screen.');
    expect(md).toContain('Listen first here.');
    expect(md).toContain('Open now: Goal open: Run a half (/fake/goal-1)');
    expect(md.indexOf('## Where he is talking from')).toBeGreaterThan(md.indexOf('## How the tools work'));
  });

  it('without a note, or with a note that fails, the place still counts', async () => {
    const f = fakeSampler();
    await mount('/fake');
    fakeSpace.note = undefined;
    act(() => s.ask('hello'));
    let md = first(await f.call(0));
    expect(md).toContain('## Where he is talking from');
    expect(md).not.toContain('Open now:');
    fakeSpace.note = new Error('no read');
    act(() => s.ask('hello again'));
    md = first(await f.call(1));
    expect(md).toContain('Listen first here.');
    expect(md).not.toContain('Open now:');
  });

  it('off the space, and on Home, there is no place', async () => {
    const f = fakeSampler();
    await mount('/');
    act(() => s.ask('hello'));
    expect(first(await f.call(0))).not.toContain('## Where he is talking from');
  });

  it("a space's steady pace means never quick there", async () => {
    fakeSpace.pace = 'steady';
    const f = fakeSampler();
    await mount('/fake');
    act(() => s.ask('weighed 71.4'));
    expect((await f.call(0)).opts.modelTier).toBe('default');
  });
});
