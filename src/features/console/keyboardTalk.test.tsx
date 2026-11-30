import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ShellProvider } from '@/app/shellContext';
import { profileRepo, resetAll } from '@/data/repo';
import { setBrowserVoice, type BrowserVoice, type BrowserVoiceState } from '@/lib/claude/browserVoice';
import type { SampleMessage, SampleOptions } from '@/lib/claude/host';
import { resetVoiceHubs } from '@/lib/claude/voice';
import { ConsoleScreen } from './ConsoleScreen';
import { VoiceSessionProvider } from './session';
import { KEYBOARD_TALK_LINE } from './ui/useKeyboardTalk';
import { TALK_BLUR_MS, TALK_ECHO_TAIL_MS, TALK_PAUSE_MS } from './ui/keyboardTalk';

const g = globalThis as { claude?: unknown };

type Sample = (input: string | SampleMessage[], opts?: SampleOptions) => Promise<{ text: string; truncated: boolean }>;

/** Claude on the page; a microphone only when `dictation` is given (the laptop). */
function withClaude(sample: Sample, dictation?: object) {
  const fn = Object.assign(sample, { limits: async () => ({ tools: { maxCount: 16 } }) });
  g.claude = { use: async (name: string) => (name === 'sample' ? fn : name === 'dictation' ? (dictation ?? null) : null) };
}

function fakeDevice() {
  let state: BrowserVoiceState = { works: true, speaking: false, voices: [], voiceId: null };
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
  setBrowserVoice(voice, { unlock: vi.fn(), play: vi.fn() });
  return { voice, talking: (on: boolean) => act(() => set({ speaking: on })) };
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

async function openTalk() {
  if (!screen.queryByTestId('conversation')) fireEvent.click(await screen.findByTestId('talk-pill'));
  return screen.findByTestId('conversation');
}

/** What dictation does: the field's value changes, one input event each time. */
function dictate(text: string) {
  fireEvent.change(screen.getByTestId('voice-text'), { target: { value: text } });
}

const wait = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)));

beforeEach(async () => {
  await resetAll();
  localStorage.clear();
  resetVoiceHubs();
  await profileRepo.ensure('Jai');
  await profileRepo.update({ onboardedAt: '2026-11-01T00:00:00.000Z' });
});

afterEach(() => {
  delete g.claude;
  setBrowserVoice(undefined);
});

describe('keyboard-mic talk in the composer', () => {
  it('the mic starts talk mode: the field is focused, the line shows, a pause sends it, and the mode stays on', async () => {
    const sample = vi.fn<Sample>(async () => ({ text: 'Noted.', truncated: false }));
    withClaude(sample);
    const device = fakeDevice();
    renderConsole();
    await openTalk();
    const mic = await screen.findByTestId('talk-mic');
    expect(screen.queryByTestId('speak')).toBeNull();
    fireEvent.click(mic);
    expect(screen.getByTestId('voice-text')).toHaveFocus();
    expect(screen.getByTestId('keyboard-talk')).toHaveTextContent(KEYBOARD_TALK_LINE);
    expect(device.voice.unlock).toHaveBeenCalled();

    dictate('slept seven hours');
    await wait(TALK_PAUSE_MS - 400);
    expect(sample).not.toHaveBeenCalled();
    dictate('slept seven hours and did the gym');
    await wait(TALK_PAUSE_MS - 400);
    expect(sample).not.toHaveBeenCalled();
    await waitFor(() => expect(sample).toHaveBeenCalledTimes(1), { timeout: 2000 });
    const msgs = sample.mock.calls[0]![0] as SampleMessage[];
    expect(msgs.at(-1)!.content.endsWith('slept seven hours and did the gym')).toBe(true);
    // Said by voice: auto goes out at the fast pace (the default tier, light thinking).
    expect(sample.mock.calls[0]![1]!).toMatchObject({ modelTier: 'default', effort: 'low' });
    expect(screen.getByTestId('voice-text')).toHaveValue('');
    expect(screen.getByTestId('keyboard-talk')).toBeInTheDocument();
    // The answer is read in the device's voice.
    await waitFor(() => expect(device.voice.speak).toHaveBeenCalledWith('Noted.', { rate: 1.25 }));
  });

  it('drops what arrives while the reply is spoken and just after, and a tap stops the speaking', async () => {
    const sample = vi.fn<Sample>(async () => ({ text: 'Noted.', truncated: false }));
    withClaude(sample);
    const device = fakeDevice();
    renderConsole();
    await openTalk();
    fireEvent.click(await screen.findByTestId('talk-mic'));
    device.talking(true);
    dictate('Noted.');
    expect(screen.getByTestId('voice-text')).toHaveValue('');
    fireEvent.pointerDown(screen.getByTestId('talk-scroll'));
    expect(device.voice.cancel).toHaveBeenCalled();
    // Stopped: the tail still counts as echo.
    dictate('Noted again');
    expect(screen.getByTestId('voice-text')).toHaveValue('');
    await wait(TALK_ECHO_TAIL_MS + 50);
    dictate('what about lunch');
    expect(screen.getByTestId('voice-text')).toHaveValue('what about lunch');
    await waitFor(() => expect(sample).toHaveBeenCalledTimes(1), { timeout: 2500 });
  });

  it('Jot keeps the line with no call and the mode stays on', async () => {
    const sample = vi.fn<Sample>(async () => ({ text: 'Noted.', truncated: false }));
    withClaude(sample);
    fakeDevice();
    renderConsole();
    await openTalk();
    fireEvent.click(await screen.findByTestId('talk-mic'));
    dictate('lunch 2 roti dal');
    fireEvent.click(screen.getByTestId('voice-jot'));
    expect(await screen.findByTestId('jot-notice')).toBeInTheDocument();
    await wait(TALK_PAUSE_MS + 200);
    expect(sample).not.toHaveBeenCalled();
    expect(screen.getByTestId('keyboard-talk')).toBeInTheDocument();
  });

  it('"note:" said in talk mode is kept as a jot', async () => {
    const sample = vi.fn<Sample>(async () => ({ text: 'Noted.', truncated: false }));
    withClaude(sample);
    fakeDevice();
    renderConsole();
    await openTalk();
    fireEvent.click(await screen.findByTestId('talk-mic'));
    dictate('note: call the bank Friday');
    await waitFor(() => expect(screen.getByTestId('you-line')).toHaveTextContent('call the bank Friday'), { timeout: 2500 });
    expect(screen.getByTestId('you-line')).toHaveAttribute('data-jot', 'true');
    expect(sample).not.toHaveBeenCalled();
  });

  it('Stop ends the mode; typing then waits for Send', async () => {
    const sample = vi.fn<Sample>(async () => ({ text: 'Noted.', truncated: false }));
    withClaude(sample);
    fakeDevice();
    renderConsole();
    await openTalk();
    fireEvent.click(await screen.findByTestId('talk-mic'));
    fireEvent.click(screen.getByTestId('keyboard-talk-stop'));
    expect(screen.queryByTestId('keyboard-talk')).toBeNull();
    dictate('just typing');
    await wait(TALK_PAUSE_MS + 200);
    expect(sample).not.toHaveBeenCalled();
    expect(screen.getByTestId('voice-text')).toHaveValue('just typing');
  });

  it('leaving the field for more than a few seconds ends the mode', async () => {
    withClaude(async () => ({ text: 'Noted.', truncated: false }));
    fakeDevice();
    renderConsole();
    await openTalk();
    fireEvent.click(await screen.findByTestId('talk-mic'));
    const box = screen.getByTestId('voice-text');
    fireEvent.blur(box);
    await wait(1000);
    fireEvent.focus(box);
    await wait(TALK_BLUR_MS - 500);
    expect(screen.getByTestId('keyboard-talk')).toBeInTheDocument();
    fireEvent.blur(box);
    await wait(TALK_BLUR_MS + 100);
    expect(screen.queryByTestId('keyboard-talk')).toBeNull();
  }, 15_000);

  it('the laptop, where the host gives dictation, keeps its own microphone and no talk mode', async () => {
    const sample = vi.fn<Sample>(async () => ({ text: 'Noted.', truncated: false }));
    const dictation = { start: vi.fn(async () => undefined), stop: vi.fn(async () => undefined), onPartial: vi.fn(), onFinal: vi.fn(), onState: vi.fn() };
    withClaude(sample, dictation);
    renderConsole();
    await openTalk();
    expect(await screen.findByTestId('speak')).toBeInTheDocument();
    expect(screen.queryByTestId('talk-mic')).toBeNull();
    dictate('typed on the laptop');
    await wait(TALK_PAUSE_MS + 200);
    expect(sample).not.toHaveBeenCalled();
    expect(screen.getByTestId('voice-text')).toHaveValue('typed on the laptop');
  });
});
