import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { dayLogRepo, profileRepo, resetAll } from '@/data/repo';
import { addDays } from '@/lib/dates';
import { QuestsDetail, QuestsTile } from './QuestsTile';

const TODAY = '2026-11-25';
const q = (id: string, text: string, extra: Record<string, unknown> = {}) => ({ id, text, done: false, ...extra });

function renderBoth() {
  return render(
    <MemoryRouter>
      <QuestsTile date={TODAY} onOpen={() => undefined} />
      <QuestsDetail date={TODAY} />
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('promises and quests', () => {
  it("counts last night's letter as today's, without the promises on that letter's log", async () => {
    const night = addDays(TODAY, -1);
    await dayLogRepo.update(night, { briefMd: 'Letter', quests: [q('a', 'Run 5 km'), q('b', 'Read 20 pages'), q('p0', 'Call the bank', { by: 'talk', done: true })] });
    await dayLogRepo.update(TODAY, { quests: [q('p1', 'Email the client', { by: 'talk' })] });
    renderBoth();
    const tile = await screen.findByTestId('tile-quests');
    await waitFor(() => expect(tile).toHaveTextContent('3of 3 open'));
    expect(tile).toHaveTextContent('Email the client');
    expect(screen.getByTestId('quests')).not.toHaveTextContent('Call the bank');
    expect(screen.getByTestId('quests')).toHaveTextContent("Today's quests");
  });

  it('keeps an old letter out of today and shows late promises with their days', async () => {
    await dayLogRepo.update(addDays(TODAY, -30), { briefMd: 'Old letter', quests: [q('a', 'Run 5 km'), q('b', 'Read 20 pages'), q('c', 'Stretch')] });
    await dayLogRepo.update(addDays(TODAY, -2), { quests: [q('p1', 'Send the invoice', { by: 'talk' })] });
    renderBoth();
    const tile = await screen.findByTestId('tile-quests');
    await waitFor(() => expect(tile).toHaveTextContent('1of 1 open'));
    expect(tile).toHaveTextContent('Send the invoice');
    const promises = screen.getByTestId('promises');
    expect(promises).toHaveTextContent('2 days late');
    expect(screen.getByTestId('quests')).toHaveTextContent('From the letter of');

    // Ticking a promise ticks it on the log that holds it.
    fireEvent.click(within(promises).getByRole('checkbox'));
    await waitFor(async () => expect((await dayLogRepo.get(addDays(TODAY, -2)))?.quests[0]?.done).toBe(true));
  });

  it('invites a question when the only letter is old and nothing is promised', async () => {
    await dayLogRepo.update(addDays(TODAY, -30), { briefMd: 'Old letter', quests: [q('a', 'Run 5 km')] });
    renderBoth();
    await waitFor(() => expect(screen.getByTestId('tile-quests')).toHaveTextContent('No quests for today. Ask Claude what to do now.'));
  });

  it('says how many promises were kept this week', async () => {
    await dayLogRepo.update(addDays(TODAY, -1), { quests: [q('p1', 'Call home', { by: 'talk', done: true }), q('p2', 'Send the invoice', { by: 'talk' })] });
    await dayLogRepo.update(addDays(TODAY, -3), { quests: [q('p3', 'Stretch', { by: 'talk', done: true })] });
    renderBoth();
    await waitFor(() => expect(screen.getByTestId('say-do')).toHaveTextContent('Kept 2 of 3 this week'));
  });
});
