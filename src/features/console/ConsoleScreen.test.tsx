import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ShellProvider } from '@/app/shellContext';
import { dayLogRepo, noteRepo, profileRepo, resetAll, routineRepo } from '@/data/repo';
import { OPUS_MODEL, type SampleMessage, type SampleOptions } from '@/lib/claude/host';
import { resetVoiceHubs } from '@/lib/claude/voice';
import { DEFAULT_ROLLOVER_HOUR, todayKey } from '@/lib/dates';
import type { PendingChange } from './commands';
import { ConsoleScreen } from './ConsoleScreen';
import { VoiceSessionProvider } from './session';
import { VoiceSessionContext, type VoiceSession } from './sessionContext';
import type { Voice } from './useVoice';

const g = globalThis as { claude?: unknown };

type Sample = (input: string | SampleMessage[], opts?: SampleOptions) => Promise<{ text: string; truncated: boolean; modelApplied?: string }>;

function withClaude(sample: Sample, limits: { tools?: { maxCount: number } } = { tools: { maxCount: 16 } }) {
  const fn = Object.assign(sample, { limits: async () => limits });
  g.claude = { use: async (name: string) => (name === 'sample' ? fn : null) };
}

function renderConsole() {
  return render(
    <MemoryRouter>
      <ShellProvider>
        <VoiceSessionProvider>
          <ConsoleScreen />
        </VoiceSessionProvider>
      </ShellProvider>
    </MemoryRouter>,
  );
}

/** Bring up the conversation from the talk pill (jsdom is a phone: no media queries match). */
async function openTalk() {
  if (!screen.queryByTestId('conversation')) fireEvent.click(await screen.findByTestId('talk-pill'));
  return screen.findByTestId('conversation');
}

async function say(text: string) {
  await openTalk();
  const box = await screen.findByTestId('voice-text');
  fireEvent.change(box, { target: { value: text } });
  await waitFor(() => expect(screen.getByTestId('voice-send')).not.toBeDisabled());
  fireEvent.click(screen.getByTestId('voice-send'));
}

beforeEach(async () => {
  await resetAll();
  localStorage.clear();
  resetVoiceHubs();
  await profileRepo.ensure('Jai');
  await profileRepo.update({ onboardedAt: '2026-11-01T00:00:00.000Z' });
  await routineRepo.create({
    name: 'Gym',
    pillar: 'BODY',
    subStat: 'Strength',
    weight: 3,
    days: [],
    upside: '',
    cost: '',
    streak: 0,
    shields: 1,
    archived: false,
    sortOrder: 0,
  });
});

afterEach(() => {
  delete g.claude;
});

describe('ConsoleScreen with the real session', () => {
  it('shows the tiles before anything is said, and an empty talk that invites a first line', async () => {
    withClaude(async () => ({ text: 'unused', truncated: false }));
    renderConsole();
    const today = await screen.findByTestId('tile-today');
    await waitFor(() => expect(today).toHaveTextContent('0 of 1'));
    // The Journey tile holds the day and the level where the Level tile used to be.
    expect(await screen.findByTestId('player-level')).toHaveTextContent('0');
    for (const id of ['tile-now', 'tile-journey', 'tile-pillars', 'tile-numbers', 'tile-knows'])
      expect(screen.getByTestId(id)).toBeInTheDocument();
    // Promises live in Coming up now; tiles that stand for a place link to it.
    expect(screen.queryByTestId('tile-quests')).toBeNull();
    expect(screen.getByTestId('tile-now-open')).toHaveAttribute('href', '/now');
    expect(screen.getByTestId('tile-knows-open')).toHaveAttribute('href', '/read');
    expect(screen.getByTestId('number-sleep')).toHaveTextContent('Tell Claude how you slept');
    const talk = await openTalk();
    await waitFor(() => expect(within(talk).getByTestId('voice-status')).toHaveTextContent('Ready'));
    expect(within(talk).getByTestId('greeting')).toHaveTextContent('Jai');
    expect(within(talk).getByTestId('openers')).toBeInTheDocument();
  });

  it('sends a line to Opus with the game and the tools, files what Claude logs, and shows where it went', async () => {
    const sample = vi.fn<Sample>(async (_input, opts) => {
      await opts!.tools!.find((t) => t.name === 'log')!.execute({ numbers: { sleepHours: 7 }, routines: [{ name: 'gym', done: true }] });
      opts!.onText?.({ text: 'Seven hours and the gym are in.', delta: 'Seven hours and the gym are in.' });
      return { text: 'Seven hours and **the gym** are in. What did you eat?', truncated: false, modelApplied: OPUS_MODEL };
    });
    withClaude(sample);
    renderConsole();
    await say('slept seven hours and did the gym');

    const reply = await screen.findByTestId('claude-line');
    await waitFor(() => expect(reply).toHaveTextContent('Seven hours and the gym are in. What did you eat?'));
    expect(reply.querySelector('strong')).toHaveTextContent('the gym');
    expect(screen.getByTestId('you-line')).toHaveTextContent('slept seven hours and did the gym');

    const [input, opts] = sample.mock.calls[0]!;
    const messages = input as SampleMessage[];
    // Something to write down goes out at the fast pace: the default tier with light thinking, and no model name.
    expect(opts).toMatchObject({ modelTier: 'default', effort: 'low' });
    expect(opts!.model).toBeUndefined();
    expect(opts!.tools!.map((t) => t.name)).toContain('log');
    // The game's data rides in the first message of the player, so a first line arrives after it.
    expect(messages.at(-1)!.role).toBe('user');
    expect(messages.at(-1)!.content.endsWith('slept seven hours and did the gym')).toBe(true);

    const date = todayKey(DEFAULT_ROLLOVER_HOUR);
    expect((await dayLogRepo.get(date))?.sleepHours).toBe(7);
    const kept = within(reply).getByTestId('kept');
    expect(kept).toHaveTextContent("Today's log");
    expect(kept).toHaveTextContent('Sleep 7 h');
    expect(kept).toHaveTextContent('Gym: done');
    const note = (await noteRepo.forDate(date)).find((n) => n.kind === 'rant');
    expect(note?.text).toContain('You: slept seven hours and did the gym');
    expect(screen.getByTestId('conversation')).toHaveTextContent(`Last answer: ${OPUS_MODEL}.`);
    // The tiles moved with it.
    await waitFor(() => expect(screen.getByTestId('number-sleep')).toHaveTextContent('7.0'));
    await waitFor(() => expect(screen.getByTestId('tile-today')).toHaveTextContent('1 of 1'));
  });

  it('holds a proposed change until Apply is pressed', async () => {
    withClaude(async (_input, opts) => {
      await opts!.tools!.find((t) => t.name === 'propose')!.execute({ changes: [{ kind: 'add_routine', name: 'Read 20 pages', pillar: 'Mind', weight: 2 }] });
      return { text: 'I proposed a reading routine. Shall I add it?', truncated: false };
    });
    renderConsole();
    await say('I want to read every day');

    const box = await screen.findByTestId('pending');
    expect(box).toHaveTextContent('Add the routine "Read 20 pages" (Mind/Calm, weight 2, daily)');
    expect((await routineRepo.listActive()).map((r) => r.name)).toEqual(['Gym']);

    fireEvent.click(within(box).getByTestId('pending-apply'));
    await waitFor(async () => expect((await routineRepo.listActive()).map((r) => r.name)).toContain('Read 20 pages'));
    await waitFor(() => expect(screen.queryByTestId('pending')).toBeNull());
  });

  it('says so where the view cannot run tools', async () => {
    const sample = vi.fn<Sample>(async () => ({ text: 'I can only talk here.', truncated: false }));
    withClaude(sample, {});
    renderConsole();
    const talk = await openTalk();
    await waitFor(() => expect(talk).toHaveTextContent('talk only'));
    await say('log my weight as 71');
    await waitFor(() => expect(sample).toHaveBeenCalled());
    expect(sample.mock.calls[0]![1]!.tools).toBeUndefined();
  });

  it('says so when Claude cannot answer and keeps what was said', async () => {
    withClaude(async () => {
      throw { code: 'rate_limited', message: 'slow down' };
    });
    renderConsole();
    await say('are you there');
    expect(await screen.findByTestId('voice-error')).toHaveTextContent(/at its limit/);
    const note = (await noteRepo.forDate(todayKey(DEFAULT_ROLLOVER_HOUR))).find((n) => n.kind === 'rant');
    expect(note?.text).toContain('You: are you there');
  });

  it('turns the ember tile into the setup invitation when there are no routines and no goals', async () => {
    const sample = vi.fn<Sample>(async () => ({ text: 'What do you want most this term?', truncated: false }));
    withClaude(sample);
    const gym = (await routineRepo.listActive())[0]!;
    await routineRepo.update(gym.id, { archived: true });
    renderConsole();
    const setup = await screen.findByTestId('tile-setup');
    expect(screen.queryByTestId('tile-today')).toBeNull();
    fireEvent.click(within(setup).getByRole('button', { name: 'Build my routines' }));
    expect(await screen.findByTestId('conversation')).toBeInTheDocument();
    await waitFor(() => expect(sample).toHaveBeenCalled());
    const last = (sample.mock.calls[0]![0] as SampleMessage[]).at(-1)!;
    expect(last.role).toBe('user');
    expect(last.content.endsWith('Build my routines')).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* The members the engine is adding, through a session made here       */
/* ------------------------------------------------------------------ */

function fakeVoice(over: Partial<Voice> = {}): Voice {
  return {
    canListen: true,
    canSpeak: true,
    mode: 'off',
    live: false,
    awake: false,
    heard: '',
    speaking: false,
    speakOn: true,
    setSpeakOn: vi.fn(),
    voiceName: 'Aria' as Voice['voiceName'],
    nextVoice: vi.fn(),
    hostVoice: true,
    handsFree: false,
    setHandsFree: vi.fn(),
    device: { available: false, works: null, voices: [], voiceId: null, setVoice: vi.fn() },
    sounds: true,
    setSounds: vi.fn(),
    answersSpoken: true,
    toggle: vi.fn(),
    toggleWake: vi.fn(),
    endListening: vi.fn(),
    speak: vi.fn(),
    hush: vi.fn(),
    unlock: vi.fn(),
    ...over,
  };
}

function pending(n: number): PendingChange[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `p${i}`,
    turn: 1,
    summary: `Change ${i + 1}`,
    change: { kind: 'archive_routine', id: `r${i}`, name: `R${i}` },
  }));
}

function fakeSession(over: Partial<VoiceSession> = {}): VoiceSession {
  return {
    date: todayKey(DEFAULT_ROLLOVER_HOUR),
    ready: true,
    online: true,
    canAct: true,
    voice: fakeVoice(),
    mood: 'idle',
    turns: [],
    writing: null,
    night: null,
    kept: [],
    pending: [],
    focus: null,
    repliedAt: null,
    effort: 'low',
    setEffort: vi.fn(),
    effortMode: 'auto',
    setEffortMode: vi.fn(),
    busy: false,
    held: null,
    needsSetup: false,
    freshStart: vi.fn(async () => ({ routines: 0, goals: 0 })),
    clearTalk: vi.fn(async () => undefined),
    applyAllPending: vi.fn(async () => undefined),
    dropAllPending: vi.fn(),
    draft: '',
    setDraft: vi.fn(),
    ask: vi.fn(),
    photos: { can: false, max: 0, accept: '' },
    attached: [],
    attach: vi.fn(async () => undefined),
    detach: vi.fn(),
    looking: false,
    stop: vi.fn(),
    applyPending: vi.fn(async () => undefined),
    dropPending: vi.fn(),
    ...over,
  };
}

function renderWith(session: VoiceSession) {
  const view = render(
    <MemoryRouter>
      <ShellProvider>
        <VoiceSessionContext.Provider value={session}>
          <ConsoleScreen />
        </VoiceSessionContext.Provider>
      </ShellProvider>
    </MemoryRouter>,
  );
  const rerender = (next: VoiceSession) =>
    view.rerender(
      <MemoryRouter>
        <ShellProvider>
          <VoiceSessionContext.Provider value={next}>
            <ConsoleScreen />
          </VoiceSessionContext.Provider>
        </ShellProvider>
      </MemoryRouter>,
    );
  return { ...view, rerender };
}

describe('ConsoleScreen with the members being added', () => {
  it('keeps the composer open while an answer is written: Stop, and a new line goes to ask', async () => {
    const s = fakeSession({ busy: true, mood: 'thinking', writing: 'Half an ans', turns: [{ who: 'you', text: 'first' }], draft: 'second' });
    renderWith(s);
    await openTalk();
    expect(screen.getByTestId('cut-hint')).toHaveTextContent('Talk or type to cut in');
    expect(screen.getByTestId('voice-text')).not.toBeDisabled();
    // Stop stays while there is text to send; Send cuts in.
    expect(screen.getByTestId('voice-stop')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('voice-send'));
    expect(s.ask).toHaveBeenCalledWith('second');
    expect(s.setDraft).toHaveBeenCalledWith('');
  });

  it('shows Stop when there is nothing typed, and a cut-off mark on a cut answer', async () => {
    const s = fakeSession({
      busy: true,
      mood: 'thinking',
      writing: '',
      turns: [
        { who: 'you', text: 'one' },
        { who: 'gm', text: 'An answer that was', cut: true },
        { who: 'you', text: 'two' },
      ],
    });
    renderWith(s);
    await openTalk();
    fireEvent.click(screen.getByTestId('voice-stop'));
    expect(s.stop).toHaveBeenCalled();
    expect(screen.getByTestId('cut-mark')).toHaveTextContent('cut off');
  });

  it("shows a line held for tonight's letter as waiting, and a notice apart from an error", async () => {
    const s = {
      ...fakeSession({
        busy: true,
        mood: 'thinking',
        night: 120,
        notice: 'Your line goes to Claude when the letter is in.',
        error: 'The letter could not be read.',
      }),
      held: 'and log water',
    };
    renderWith(s);
    await openTalk();
    expect(screen.getByTestId('held-line')).toHaveTextContent('and log water');
    expect(screen.getByTestId('voice-notice')).toHaveTextContent('when the letter is in');
    expect(screen.getByTestId('voice-error')).toHaveTextContent('could not be read');
    expect(screen.getByTestId('voice-notice')).not.toBe(screen.getByTestId('voice-error'));
  });

  it('applies and drops every proposal at once, with the session or one by one', async () => {
    const applyAllPending = vi.fn(async () => undefined);
    const dropAllPending = vi.fn();
    renderWith(fakeSession({ pending: pending(3), applyAllPending, dropAllPending }));
    await openTalk();
    expect(screen.getAllByTestId('pending-row')).toHaveLength(3);
    fireEvent.click(screen.getByTestId('pending-apply-all'));
    await waitFor(() => expect(applyAllPending).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('pending-drop-all'));
    expect(dropAllPending).toHaveBeenCalled();
  });

  it('offers Speed: Auto, Fast, Balanced and Deep, and says what Auto picked for the last line', async () => {
    const setEffortMode = vi.fn();
    renderWith(fakeSession({ effortMode: 'auto', setEffortMode, effort: 'medium', pace: 'steady', turns: [{ who: 'you', text: 'hi' }, { who: 'gm', text: 'Hello.' }] }));
    await openTalk();
    fireEvent.click(screen.getByTestId('settings-toggle'));
    expect(screen.getByTestId('effort-auto')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('effort-low')).toHaveTextContent('Fast');
    expect(screen.getByTestId('effort-medium')).toHaveTextContent('Balanced');
    expect(screen.getByRole('radiogroup', { name: 'Speed' })).toBeInTheDocument();
    expect(screen.getByTestId('effort-note')).toHaveTextContent('The last line got balanced.');
    fireEvent.click(screen.getByTestId('effort-high'));
    expect(setEffortMode).toHaveBeenCalledWith('high');
  });

  it('shows "Think deeper" under a quick or steady answer, and only then', async () => {
    const thinkDeeper = vi.fn();
    const turns = [{ who: 'you' as const, text: 'weighed 71.4' }, { who: 'gm' as const, text: 'Logged 71.4.' }];
    const view = renderWith(fakeSession({ turns, answerPace: 'quick', thinkDeeper }));
    await openTalk();
    fireEvent.click(screen.getByTestId('think-deeper'));
    expect(thinkDeeper).toHaveBeenCalled();
    view.unmount();
    renderWith(fakeSession({ turns, answerPace: null, thinkDeeper }));
    await openTalk();
    expect(screen.queryByTestId('think-deeper')).toBeNull();
  });

  it('starts fresh after a second press, says what it did and opens the setup talk', async () => {
    const freshStart = vi.fn(async () => ({ routines: 1, goals: 0 }));
    const s = fakeSession({ freshStart, needsSetup: false });
    const view = renderWith(s);
    fireEvent.click(await screen.findByTestId('more-menu'));
    fireEvent.click(screen.getByTestId('fresh-start'));
    expect(freshStart).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId('fresh-start-panel')).toHaveTextContent('This archives 1 routine and parks 0 goals'));
    await act(async () => {
      fireEvent.click(screen.getByTestId('fresh-start-confirm'));
    });
    expect(freshStart).toHaveBeenCalledTimes(1);
    view.rerender({ ...s, needsSetup: true });
    expect(await screen.findByTestId('fresh-result')).toHaveTextContent('Archived 1 routine, parked 0 goals.');
    expect(screen.getByTestId('openers')).toHaveTextContent('Set my goals');
    expect(screen.getByTestId('tile-setup')).toBeInTheDocument();
  });

  it('hides the microphone where there is none', async () => {
    renderWith(fakeSession({ voice: fakeVoice({ canListen: false, canSpeak: false }) }));
    await screen.findByTestId('more-menu');
    expect(screen.queryByTestId('pill-mic')).toBeNull();
    await openTalk();
    expect(screen.queryByTestId('speak')).toBeNull();
    expect(screen.queryByTestId('wake')).toBeNull();
    expect(screen.getByTestId('conversation')).toHaveTextContent('No microphone in this view');
  });

  it('opens the microphone straight from the pill and brings the conversation up', async () => {
    const voice = fakeVoice();
    renderWith(fakeSession({ voice }));
    fireEvent.click(await screen.findByTestId('pill-mic'));
    expect(voice.toggle).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('conversation')).toBeInTheDocument();
  });

  it('clears the chat after a second press, from the settings and from the more menu', async () => {
    const clearTalk = vi.fn(async () => undefined);
    const turns = [
      { who: 'you' as const, text: 'slept six' },
      { who: 'gm' as const, text: 'Logged.' },
    ];
    renderWith(fakeSession({ clearTalk, turns }));
    await openTalk();
    fireEvent.click(screen.getByTestId('settings-toggle'));
    fireEvent.click(screen.getByTestId('clear-chat'));
    expect(clearTalk).not.toHaveBeenCalled();
    expect(screen.getByTestId('clear-chat-panel')).toHaveTextContent('Claude starts fresh');
    await act(async () => fireEvent.click(screen.getByTestId('clear-chat-confirm')));
    expect(clearTalk).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('voice-settings')).toBeNull();

    fireEvent.click(screen.getByTestId('more-menu'));
    fireEvent.click(within(screen.getByTestId('more-panel')).getByTestId('clear-chat'));
    await act(async () => fireEvent.click(within(screen.getByTestId('more-panel')).getByTestId('clear-chat-confirm')));
    expect(clearTalk).toHaveBeenCalledTimes(2);
  });

  it('a conversation shows its state, one control to end it, and how to cut in while it speaks', async () => {
    const endListening = vi.fn();
    const voice = fakeVoice({ mode: 'chat', handsFree: true, speaking: true, live: true, endListening, answersSpoken: true });
    renderWith(fakeSession({ voice, mood: 'speaking' }));
    await openTalk();
    expect(screen.getByTestId('pill-mic')).toHaveAttribute('aria-label', 'End the conversation');
    expect(screen.getAllByTestId('voice-status')[0]).toHaveTextContent('Speaking');
    expect(screen.getByTestId('cut-in-hint')).toHaveTextContent('Say stop to cut in');
    fireEvent.click(screen.getByTestId('end-chat'));
    expect(endListening).toHaveBeenCalledTimes(1);
  });

  it('the settings offer hands-free, the device voice and sounds, and say whether the device voice works', async () => {
    const setHandsFree = vi.fn();
    const setVoice = vi.fn();
    const voice = fakeVoice({
      handsFree: true,
      setHandsFree,
      device: { available: true, works: false, voices: [{ id: 'a', name: 'Aria', lang: 'en-US' }, { id: 'd', name: 'Daniel', lang: 'en-GB' }], voiceId: 'a', setVoice },
    });
    renderWith(fakeSession({ voice }));
    await openTalk();
    expect(screen.getByTestId('pill-mic')).toHaveAttribute('aria-label', 'Start a conversation');
    fireEvent.click(screen.getByTestId('settings-toggle'));
    expect(screen.getByTestId('device-voice-state')).toHaveTextContent('did not start in this page');
    fireEvent.click(screen.getByTestId('hands-free'));
    expect(setHandsFree).toHaveBeenCalledWith(false);
    fireEvent.change(screen.getByTestId('device-voice'), { target: { value: 'd' } });
    expect(setVoice).toHaveBeenCalledWith('d');
    expect(screen.getByTestId('sounds')).toHaveAttribute('aria-checked', 'true');
  });
});

describe('photos in the composer', () => {
  const CAN = { can: true, max: 3, accept: 'image/jpeg,image/png' };
  const photo = (id: string) => ({ id, blob: new Blob([id], { type: 'image/jpeg' }), thumb: `data:image/jpeg;base64,${id}` });

  it('shows no photo button where the view cannot send photos', async () => {
    renderWith(fakeSession());
    await openTalk();
    expect(screen.queryByRole('button', { name: 'Add a photo' })).toBeNull();
    expect(screen.queryByTestId('photo-input')).toBeNull();
  });

  it('attaches picked and pasted images through the session, with the host accept list', async () => {
    const s = fakeSession({ photos: CAN });
    renderWith(s);
    await openTalk();
    expect(screen.getByRole('button', { name: 'Add a photo' })).toBeInTheDocument();
    const input = screen.getByTestId('photo-input');
    expect(input).toHaveAttribute('accept', 'image/jpeg,image/png');
    expect(input).toHaveAttribute('multiple');
    const file = new File(['x'], 'meal.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(s.attach).toHaveBeenCalledWith([file]);
    fireEvent.paste(screen.getByTestId('voice-text'), { clipboardData: { files: [file], types: ['Files'] } });
    expect(s.attach).toHaveBeenCalledTimes(2);
  });

  it('shows attached photos with remove buttons, and sends them with no words', async () => {
    const s = fakeSession({ photos: CAN, attached: [photo('a1'), photo('b2')] });
    renderWith(s);
    await openTalk();
    expect(screen.getAllByTestId('attached-photo')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Remove photo 2' }));
    expect(s.detach).toHaveBeenCalledWith('b2');
    const send = screen.getByTestId('voice-send');
    expect(send).not.toBeDisabled();
    fireEvent.click(send);
    expect(s.ask).toHaveBeenCalledWith('', { images: [s.attached[0]!.blob, s.attached[1]!.blob], photoIds: ['a1', 'b2'] });
  });

  it('shows a sent photo from this device, a chip where it is not here, and says when Claude is looking', async () => {
    localStorage.setItem('chronicle.console.photoThumbs', JSON.stringify([{ id: 'here1', url: 'data:image/jpeg;base64,AAA' }]));
    const s = fakeSession({
      photos: CAN,
      turns: [{ who: 'you', text: 'Here are 2 photos.', photos: ['here1', 'gone2'] }],
      mood: 'thinking',
      busy: true,
      writing: '',
      looking: true,
    });
    renderWith(s);
    await openTalk();
    expect(screen.getByTestId('you-photo')).toHaveAttribute('src', 'data:image/jpeg;base64,AAA');
    expect(screen.getByTestId('you-photo-chip')).toHaveTextContent('Photo');
    expect(screen.getAllByTestId('voice-status')[0]).toHaveTextContent('Looking at the photos');
    localStorage.clear();
  });
});
