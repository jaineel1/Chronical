import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router';
import { profileRepo, resetAll } from '@/data/repo';
import type { SampleMessage, SampleOptions, SampleResult } from '@/lib/claude/host';
import { resetVoiceHubs } from '@/lib/claude/voice';
import { VoiceSessionProvider } from './session';
import { useVoiceSession, type VoiceSession } from './sessionContext';
import { VoiceDock } from './VoiceDock';
import { conversationOnScreen, dockDrawsTalk, dockShown } from './VoiceDockRules';

const g = globalThis as { claude?: unknown };

interface Call {
  input: string | SampleMessage[];
  opts: SampleOptions;
  resolve(text: string): void;
}

/** A sampler whose answers the test settles; an abort rejects like the host does. No voice, no mic. */
function fakeSampler() {
  const calls: Call[] = [];
  const sample = vi.fn(
    (input: string | SampleMessage[], opts: SampleOptions = {}) =>
      new Promise<SampleResult>((resolve, reject) => {
        opts.signal?.addEventListener('abort', () => reject({ code: 'cancelled', message: 'cancelled' }));
        calls.push({ input, opts, resolve: (text) => resolve({ text, truncated: false }) });
      }),
  );
  g.claude = { use: async (name: string) => (name === 'sample' ? Object.assign(sample, { limits: async () => ({ tools: { maxCount: 16 } }) }) : null) };
  return { calls, sample, call: async (n: number) => waitFor(() => calls[n] ?? Promise.reject(new Error(`no call ${n}`))) };
}

/** Wide screens match Tailwind's `lg`; without a stub jsdom is a phone. */
function setDesktop(on: boolean) {
  if (!on) {
    delete (window as { matchMedia?: unknown }).matchMedia;
    return;
  }
  window.matchMedia = ((query: string) => ({
    matches: query.includes('min-width: 1024px'),
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

let s: VoiceSession;
let go: (path: string) => void;
function Probe() {
  s = useVoiceSession()!;
  const navigate = useNavigate();
  go = (path) => navigate(path);
  return null;
}

async function mount(path: string) {
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <VoiceSessionProvider>
        <Probe />
        <main data-testid="screen">
          <button type="button">A control on the screen</button>
        </main>
        <VoiceDock />
      </VoiceSessionProvider>
    </MemoryRouter>,
  );
  await waitFor(() => expect(s.online).toBe(true));
  return view;
}

const first = (c: Call) => (c.input as SampleMessage[])[0]!.content as string;
const orb = () => screen.getByTestId('voice-dock');

beforeEach(async () => {
  await resetAll();
  localStorage.clear();
  resetVoiceHubs();
  await profileRepo.ensure('Jai');
  await profileRepo.update({ onboardedAt: '2026-11-01T00:00:00.000Z' });
});

afterEach(() => {
  delete g.claude;
  setDesktop(false);
});

describe('where the conversation is drawn', () => {
  it('the orb is everywhere the conversation is not on screen, and never on the onboarding', () => {
    expect(conversationOnScreen('/', true)).toBe(true);
    expect(conversationOnScreen('/', false)).toBe(false);
    expect(dockShown('/', true)).toBe(false);
    expect(dockShown('/', false)).toBe(true);
    expect(dockShown('/food', true)).toBe(true);
    expect(dockShown('/onboarding/welcome', false)).toBe(false);
    // Home on a phone opens Home's own sheet; the dock draws it everywhere else.
    expect(dockDrawsTalk('/', false)).toBe(false);
    expect(dockDrawsTalk('/goals/g1', false)).toBe(true);
  });
});

describe('the dock on a wide screen', () => {
  beforeEach(() => setDesktop(true));

  it('opens a labelled, non-modal panel in place, with no call and focus inside, and closes back to the orb', async () => {
    const f = fakeSampler();
    await mount('/food');
    expect(orb()).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(orb());
    const panel = await screen.findByTestId('talk-panel');
    expect(panel).toHaveAttribute('role', 'dialog');
    expect(panel).toHaveAttribute('aria-modal', 'false');
    expect(panel).toHaveAccessibleName('Conversation with Claude');
    expect(panel).toContainElement(screen.getByTestId('conversation'));
    await waitFor(() => expect(panel).toHaveFocus());
    expect(orb()).toHaveAttribute('aria-expanded', 'true');
    expect(orb()).toHaveAttribute('aria-controls', panel.id);
    expect(screen.queryByTestId('dock-text')).toBeNull();
    // Not modal: the screen behind is still there to use.
    expect(screen.getByRole('button', { name: 'A control on the screen' })).toBeVisible();
    expect(f.sample).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('conversation-close'));
    expect(screen.queryByTestId('talk-panel')).toBeNull();
    expect(orb()).toHaveFocus();
    expect(orb()).toHaveAttribute('aria-expanded', 'false');
  });

  it('stays open across a route change, and the orb closes it', async () => {
    fakeSampler();
    await mount('/food');
    fireEvent.click(orb());
    await screen.findByTestId('talk-panel');
    act(() => go('/goals'));
    expect(await screen.findByTestId('talk-panel')).toBeInTheDocument();
    expect(s.talkOpen).toBe(true);
    fireEvent.click(orb());
    expect(screen.queryByTestId('talk-panel')).toBeNull();
  });

  it('Escape inside closes it and is the one key it prevents; Escape outside leaves it', async () => {
    fakeSampler();
    await mount('/food');
    fireEvent.click(orb());
    const panel = await screen.findByTestId('talk-panel');
    // Another key inside is left alone.
    expect(fireEvent.keyDown(screen.getByTestId('voice-text'), { key: 'a' })).toBe(true);
    // Escape outside the panel does not close it.
    fireEvent.keyDown(screen.getByRole('button', { name: 'A control on the screen' }), { key: 'Escape' });
    expect(screen.getByTestId('talk-panel')).toBeInTheDocument();
    const notPrevented = fireEvent.keyDown(panel, { key: 'Escape' });
    expect(notPrevented).toBe(false);
    expect(screen.queryByTestId('talk-panel')).toBeNull();
    expect(orb()).toHaveFocus();
  });

  it('Escape with focus dropped to the page (after Send) still closes it', async () => {
    fakeSampler();
    await mount('/food');
    fireEvent.click(orb());
    await screen.findByTestId('talk-panel');
    (document.activeElement as HTMLElement | null)?.blur();
    expect(fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(false);
    expect(screen.queryByTestId('talk-panel')).toBeNull();
  });

  it('Escape in the text box while an answer is written stops the answer, and the next closes', async () => {
    const f = fakeSampler();
    await mount('/food');
    fireEvent.click(orb());
    await screen.findByTestId('talk-panel');
    act(() => s.ask('tell me something'));
    const c = await f.call(0);
    await waitFor(() => expect(s.busy).toBe(true));
    fireEvent.keyDown(screen.getByTestId('voice-text'), { key: 'Escape' });
    await waitFor(() => expect(c.opts.signal!.aborted).toBe(true));
    expect(screen.getByTestId('talk-panel')).toBeInTheDocument();
    await waitFor(() => expect(s.busy).toBe(false));
    fireEvent.keyDown(screen.getByTestId('voice-text'), { key: 'Escape' });
    expect(screen.queryByTestId('talk-panel')).toBeNull();
  });

  it('there is no orb on Home, where the column is, and asking there opens nothing', async () => {
    const f = fakeSampler();
    await mount('/');
    expect(screen.queryByTestId('voice-dock')).toBeNull();
    act(() => s.ask('hello'));
    await f.call(0);
    expect(s.talkOpen).toBe(false);
    act(() => go('/food'));
    await screen.findByTestId('voice-dock');
    expect(screen.queryByTestId('talk-panel')).toBeNull();
  });

  it('ask from a screen opens the panel, so he sees the answer there', async () => {
    const f = fakeSampler();
    await mount('/food');
    act(() => s.ask('what should I eat'));
    const panel = await screen.findByTestId('talk-panel');
    const c = await f.call(0);
    await act(async () => c.resolve('Paneer and rice, about 40 g protein.'));
    await waitFor(() => expect(panel).toHaveTextContent('Paneer and rice'));
  });

  it('openTalk can bring the screen’s own openers, and closing forgets them', async () => {
    fakeSampler();
    await mount('/feelings');
    act(() => s.openTalk?.({ openers: ['Today was hard.'] }));
    const panel = await screen.findByTestId('talk-panel');
    expect(panel).toHaveTextContent('Today was hard.');
    act(() => s.closeTalk?.());
    expect(s.talkOpeners).toBeUndefined();
  });
});

describe('the dock on a phone', () => {
  it('opens the sheet in place on another screen, with no call', async () => {
    const f = fakeSampler();
    await mount('/food');
    fireEvent.click(orb());
    const sheet = await screen.findByTestId('talk-sheet');
    expect(sheet).toContainElement(screen.getByTestId('conversation'));
    expect(f.sample).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('conversation-close'));
    expect(screen.queryByTestId('talk-sheet')).toBeNull();
    expect(s.talkOpen).toBe(false);
  });

  it('shows the orb on Home, where it opens Home’s own sheet (the dock does not draw a second one)', async () => {
    fakeSampler();
    await mount('/');
    fireEvent.click(orb());
    expect(s.talkOpen).toBe(true);
    expect(screen.queryByTestId('talk-sheet')).toBeNull();
  });

  it('a screen Claude shows takes the sheet out of the way', async () => {
    const f = fakeSampler();
    await mount('/food');
    act(() => s.ask('show me my goals'));
    await screen.findByTestId('talk-sheet');
    const c = await f.call(0);
    await act(async () => {
      await c.opts.tools!.find((t) => t.name === 'show')!.execute({ screen: 'goals' });
    });
    await waitFor(() => expect(s.talkOpen).toBe(false));
  });
});

describe('a line from the panel carries the space of the screen he is on', () => {
  beforeEach(() => setDesktop(true));

  async function sendFromPanel(line: string) {
    fireEvent.click(orb());
    await screen.findByTestId('talk-panel');
    fireEvent.change(screen.getByTestId('voice-text'), { target: { value: line } });
    fireEvent.click(screen.getByTestId('voice-send'));
  }

  it('from /feelings the prompt has the Feelings section', async () => {
    const f = fakeSampler();
    await mount('/feelings');
    await sendFromPanel('rough day honestly');
    const md = first(await f.call(0));
    expect(md).toContain('## Where he is talking from\nHe is on the Feelings screen.');
  });

  it('from /now there is none', async () => {
    const f = fakeSampler();
    await mount('/now');
    await sendFromPanel('what is next');
    expect(first(await f.call(0))).not.toContain('## Where he is talking from');
  });
});
