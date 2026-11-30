import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ShellProvider } from '@/app/shellContext';
import { checkinRepo } from '@/data/checkinRepo';
import { db } from '@/data/db';
import { pageRepo } from '@/data/pageRepo';
import { profileRepo, resetAll } from '@/data/repo';
import { VoiceSessionContext, type VoiceSession } from '@/features/console/sessionContext';
import type { Voice } from '@/features/console/useVoice';
import { DEFAULT_ROLLOVER_HOUR, addDays, todayKey } from '@/lib/dates';
import { FeelingsScreen, TALK_OPENERS } from './FeelingsScreen';
import { FeelingsTile } from './FeelingsTile';
import { UNDO_MS } from './queries';

const today = () => todayKey(DEFAULT_ROLLOVER_HOUR);

function fakeSession(): VoiceSession {
  const voice = {
    canListen: false, canSpeak: false, mode: 'off', live: false, awake: false, heard: '', speaking: false, speakOn: false, setSpeakOn: vi.fn(),
    voiceName: 'Aria', nextVoice: vi.fn(), hostVoice: true, handsFree: false, setHandsFree: vi.fn(),
    device: { available: false, works: null, voices: [], voiceId: null, setVoice: vi.fn() }, sounds: false, setSounds: vi.fn(), answersSpoken: false,
    toggle: vi.fn(), toggleWake: vi.fn(), endListening: vi.fn(), speak: vi.fn(), hush: vi.fn(), unlock: vi.fn(),
  } as unknown as Voice;
  return {
    date: today(), ready: true, online: true, canAct: true, voice, mood: 'idle', turns: [], writing: null, night: null, kept: [], pending: [], focus: null,
    repliedAt: null, effort: 'low', setEffort: vi.fn(), effortMode: 'auto', setEffortMode: vi.fn(), busy: false, held: null, needsSetup: false,
    freshStart: vi.fn(async () => ({ routines: 0, goals: 0 })), clearTalk: vi.fn(async () => undefined), applyAllPending: vi.fn(async () => undefined),
    dropAllPending: vi.fn(), draft: '', setDraft: vi.fn(), ask: vi.fn(), photos: { can: false, max: 0, accept: '' }, attached: [],
    attach: vi.fn(async () => undefined), detach: vi.fn(), looking: false, stop: vi.fn(), applyPending: vi.fn(async () => undefined), dropPending: vi.fn(),
  };
}

function renderScreen(session: VoiceSession | null = null) {
  return render(
    <ShellProvider>
      <MemoryRouter initialEntries={['/feelings']}>
        <VoiceSessionContext.Provider value={session}>
          <Routes>
            <Route path="feelings/*" element={<FeelingsScreen />} />
          </Routes>
        </VoiceSessionContext.Provider>
      </MemoryRouter>
    </ShellProvider>,
  );
}

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});
afterEach(() => vi.useRealTimers());

describe('FeelingsScreen', () => {
  it('keeps a check-in with feelings and a line, and takes it back with undo', async () => {
    renderScreen();
    fireEvent.click(await screen.findByTestId('mood-2'));
    expect(screen.getByTestId('mood-2')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(screen.getByTestId('feeling-chips')).getByRole('button', { name: 'tired' }));
    fireEvent.change(screen.getByTestId('feeling-own'), { target: { value: 'Heavy' } });
    fireEvent.keyDown(screen.getByTestId('feeling-own'), { key: 'Enter' });
    expect(within(screen.getByTestId('feeling-chips')).getByRole('button', { name: 'heavy' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(screen.getByTestId('checkin-note'), { target: { value: 'Short night.' } });
    fireEvent.click(screen.getByTestId('checkin-save'));
    expect(await screen.findByTestId('checkin-kept')).toHaveTextContent('Kept: Low, tired, heavy.');
    const [c] = await checkinRepo.forDay(today());
    expect(c).toMatchObject({ mood: 2, feelings: ['tired', 'heavy'], note: 'Short night.', by: 'you' });
    expect(await screen.findByTestId('checkin-row')).toHaveTextContent('Low, tired, heavy');
    fireEvent.click(screen.getByTestId('checkin-undo'));
    await waitFor(() => expect(screen.queryByTestId('checkin-row')).toBeNull());
    expect(await db.checkins.count()).toBe(0);
  });

  it('lets undo go after a few seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderScreen();
    fireEvent.click(await screen.findByTestId('mood-4'));
    fireEvent.click(screen.getByTestId('checkin-save'));
    await screen.findByTestId('checkin-kept');
    act(() => vi.advanceTimersByTime(UNDO_MS + 10));
    await waitFor(() => expect(screen.queryByTestId('checkin-undo')).toBeNull());
    expect(await db.checkins.count()).toBe(1);
  });

  it('always has the crisis line, with working tel: links', async () => {
    renderScreen();
    const line = await screen.findByTestId('crisis-line');
    expect(line).toHaveTextContent(
      'If you are in danger, or thinking about ending your life: call Tele-MANAS on 14416 (free, 24 hours, Government of India) or 112 in an emergency. Telling one person you trust tonight matters more than anything on this screen.',
    );
    expect(within(line).getByRole('link', { name: '14416' })).toHaveAttribute('href', 'tel:14416');
    expect(within(line).getByRole('link', { name: '112' })).toHaveAttribute('href', 'tel:112');
  });

  it('has no talk button outside the claude.ai build, and Save is the one ember button', async () => {
    renderScreen(null);
    fireEvent.click(await screen.findByTestId('mood-3'));
    expect(screen.queryByTestId('feelings-talk-open')).toBeNull();
    expect(screen.getByTestId('checkin-save').className).toContain('bg-ember');
  });

  it('opens the talk with Claude there, with its own openers, and sends nothing by itself', async () => {
    const s = { ...fakeSession(), openTalk: vi.fn() };
    renderScreen(s);
    fireEvent.click(await screen.findByTestId('feelings-talk-open'));
    expect(s.openTalk).toHaveBeenCalledWith({ openers: TALK_OPENERS });
    expect(s.ask).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByTestId('mood-3'));
    expect(screen.getByTestId('checkin-save').className).not.toContain('bg-ember');
  });

  it('shows how he has been, the feelings named most, and what helps', async () => {
    const t = today();
    for (let i = 0; i < 9; i++) await checkinRepo.add({ date: addDays(t, -i), mood: i < 7 ? 4 : 2, feelings: i % 2 ? ['tired'] : ['calm', 'tired'] });
    await pageRepo.save({ title: 'What helps', body: '- A walk after dinner\n- Calling Kavan', by: 'claude' });
    renderScreen();
    await waitFor(() => expect(screen.getAllByTestId('bar-day')).toHaveLength(9));
    expect(screen.getAllByTestId('bar-empty')).toHaveLength(21);
    expect(screen.getByTestId('feelings-week')).toHaveTextContent('The last 7 days averaged 4, the 7 before 2.');
    expect(screen.getByTestId('feelings-named')).toHaveTextContent('tired 9');
    expect(screen.getByTestId('feelings-named')).toHaveTextContent('calm 5');
    expect(screen.queryByTestId('feelings-patterns')).toBeNull();
    expect(screen.getByTestId('feelings-helps')).toHaveTextContent('Calling Kavan');
  });

  it('invites a first check-in and a list of what helps when there is nothing yet', async () => {
    renderScreen();
    await waitFor(() => expect(screen.getByTestId('feelings-history')).toHaveTextContent('Check in above'));
    await waitFor(() => expect(screen.getByTestId('feelings-helps')).toHaveTextContent('Tell Claude what helps on a hard day, and it keeps the list here.'));
  });
});

describe('FeelingsTile', () => {
  function renderTile() {
    return render(
      <MemoryRouter>
        <FeelingsTile date={today()} />
      </MemoryRouter>,
    );
  }

  it('keeps a check-in in one press, says Kept, and undoes it', async () => {
    renderTile();
    await waitFor(() => expect(screen.getByTestId('feelings-last')).toHaveTextContent('One press keeps how you are.'));
    fireEvent.click(screen.getByTestId('mood-5'));
    expect(await screen.findByTestId('feelings-kept')).toHaveTextContent('Kept: Very good');
    expect((await checkinRepo.forDay(today()))[0]).toMatchObject({ mood: 5, by: 'you' });
    fireEvent.click(screen.getByTestId('feelings-undo'));
    await waitFor(() => expect(screen.queryByTestId('feelings-kept')).toBeNull());
    expect(await db.checkins.count()).toBe(0);
  });

  it('shows the last check-in in a line and opens Feelings', async () => {
    await checkinRepo.add({ date: today(), mood: 3, feelings: ['flat'], at: new Date().toISOString() });
    renderTile();
    await waitFor(() => expect(screen.getByTestId('feelings-last')).toHaveTextContent(/^Last: Okay, flat, today \d\d:\d\d$/));
    expect(screen.getByTestId('tile-feelings-open')).toHaveAttribute('href', '/feelings');
  });
});
