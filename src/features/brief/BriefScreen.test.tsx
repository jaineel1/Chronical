import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ShellProvider } from '@/app/shellContext';
import { datedRepo } from '@/data/datedRepo';
import { profileRepo, resetAll } from '@/data/repo';
import { VoiceSessionContext, type VoiceSession } from '@/features/console/sessionContext';
import { addDays, todayKey } from '@/lib/dates';
import { BriefScreen, PLAN_LINE } from './BriefScreen';

const hub = vi.hoisted(() => ({ tts: null as null | { speak: (t: string) => Promise<void>; stop: () => void; onState: () => void } }));
vi.mock('@/lib/claude/useHost', async (orig) => ({ ...(await orig<typeof import('@/lib/claude/useHost')>()), useTtsHub: () => hub.tts }));

function renderBrief(session: Partial<VoiceSession> | null = null) {
  return render(
    <ShellProvider>
      <VoiceSessionContext.Provider value={session as VoiceSession | null}>
        <MemoryRouter>
          <BriefScreen />
        </MemoryRouter>
      </VoiceSessionContext.Provider>
    </ShellProvider>,
  );
}

const today = todayKey();

beforeEach(async () => {
  hub.tts = null;
  await resetAll();
  await profileRepo.ensure('Jaineel');
});

describe('BriefScreen', () => {
  it('invites the next thing when there is nothing, with no buttons outside the claude.ai build', async () => {
    renderBrief();
    expect(await screen.findByTestId('brief-empty')).toHaveTextContent('Tell Claude');
    expect(screen.queryByTestId('brief-read')).toBeNull();
    expect(screen.queryByTestId('brief-plan')).toBeNull();
  });

  it('shows the sections as tiles, and a tick marks a late item done', async () => {
    const late = await datedRepo.add({ text: 'Send the cafe refs', date: addDays(today, -2) });
    await datedRepo.add({ text: 'Dental call', date: addDays(today, 1) });
    renderBrief();
    expect(await screen.findByTestId('brief-due')).toHaveTextContent('Send the cafe refs2 days late');
    expect(screen.getByTestId('brief-coming')).toHaveTextContent('Dental calltomorrow');
    fireEvent.click(screen.getByLabelText('Done: Send the cafe refs'));
    await waitFor(() => expect(screen.queryByTestId('brief-due')).toBeNull());
    expect((await datedRepo.list({})).find((i) => i.id === late.id)?.doneAt).toBeTruthy();
  });

  it('reads it aloud sentence by sentence, and Stop stops it', async () => {
    await datedRepo.add({ text: 'Dental call', date: addDays(today, 1) });
    const said: string[] = [];
    let finish: () => void = () => undefined;
    const stop = vi.fn();
    hub.tts = { speak: (t) => new Promise<void>((r) => { said.push(t); finish = r; }), stop, onState: () => undefined };
    renderBrief();
    fireEvent.click(await screen.findByTestId('brief-read'));
    await waitFor(() => expect(said).toEqual(['Coming up.']));
    await act(async () => finish());
    await waitFor(() => expect(said).toEqual(['Coming up.', 'Dental call, tomorrow.']));
    fireEvent.click(screen.getByTestId('brief-stop'));
    expect(stop).toHaveBeenCalled();
    await act(async () => finish());
    expect(said).toHaveLength(2);
    expect(screen.getByTestId('brief-read')).toBeInTheDocument();
  });

  it('asks Claude to plan the day where Claude is on the page', async () => {
    await datedRepo.add({ text: 'Dental call', date: addDays(today, 1) });
    const ask = vi.fn(async () => undefined);
    renderBrief({ ask } as Partial<VoiceSession>);
    fireEvent.click(await screen.findByTestId('brief-plan'));
    expect(ask).toHaveBeenCalledWith(PLAN_LINE);
  });
});
