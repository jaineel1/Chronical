import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { datedRepo } from '@/data/datedRepo';
import { dayLogRepo, profileRepo, resetAll } from '@/data/repo';
import { addDays } from '@/lib/dates';
import { UpcomingTile } from './UpcomingTile';

const TODAY = '2026-11-25'; // a Wednesday

function renderTile() {
  return render(
    <MemoryRouter>
      <UpcomingTile date={TODAY} />
    </MemoryRouter>,
  );
}

const rowTexts = () => screen.getAllByTestId('upcoming-row').map((r) => r.textContent);

beforeEach(async () => {
  // Ticks are stamped with the clock: put the clock on TODAY so "ticked today" means TODAY.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00`));
  await resetAll();
  await profileRepo.ensure('Jai');
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the coming-up tile', () => {
  it('invites the first one when there is nothing at all', async () => {
    renderTile();
    expect(await screen.findByText(/Nothing with a date yet/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add one' })).toHaveAttribute('href', '/upcoming');
  });

  it('lists late, today, promises and quests, then the next five, with a weekly count', async () => {
    await datedRepo.add({ text: 'Send references', date: addDays(TODAY, -2) });
    await datedRepo.add({ text: 'Call the clinic', date: TODAY, time: '10:00' });
    await datedRepo.add({ text: 'Booking page', date: addDays(TODAY, 2), hoursLeft: 6 });
    for (let i = 1; i <= 6; i++) await datedRepo.add({ text: `Next ${i}`, date: addDays(TODAY, 10 + i) });
    await dayLogRepo.update(addDays(TODAY, -1), { briefMd: 'Letter', quests: [{ id: 'q1', text: 'Run 5 km', done: false }] });
    await dayLogRepo.update(TODAY, { quests: [{ id: 'p1', text: 'Email the client', done: false, by: 'talk' }] });
    renderTile();
    await waitFor(() => expect(screen.getAllByTestId('upcoming-row')).toHaveLength(9));
    expect(rowTexts()).toEqual([
      'Send references2 days late',
      'Call the clinicToday 10:00',
      'Email the clientpromised',
      'Run 5 kmquest',
      'Booking pageFri6 h',
      'Next 1in 11 days',
      'Next 2in 12 days',
      'Next 3in 13 days',
      'Next 4in 14 days',
    ]);
    expect(screen.getByTestId('tile-upcoming-open')).toHaveTextContent('3 this week');
  });

  it('ticks a dated item and a promise with no model call, and keeps today’s tick undoable', async () => {
    const item = await datedRepo.add({ text: 'Phone bill', date: TODAY });
    await dayLogRepo.update(TODAY, { quests: [{ id: 'p1', text: 'Email the client', done: false, by: 'talk' }] });
    renderTile();
    fireEvent.click(await screen.findByLabelText('Done: Phone bill'));
    await waitFor(async () => expect((await datedRepo.get(item.id))?.doneAt).toBeTruthy());
    expect(await screen.findByLabelText('Done: Phone bill')).toBeChecked();
    fireEvent.click(screen.getByLabelText('Done: Email the client'));
    await waitFor(async () => expect((await dayLogRepo.get(TODAY))?.quests[0]?.done).toBe(true));
    fireEvent.click(screen.getByLabelText('Done: Phone bill'));
    await waitFor(async () => expect((await datedRepo.get(item.id))?.doneAt).toBeUndefined());
  });
});

describe('promises from earlier days', () => {
  it('shows an unkept promise of an earlier day as late, lets him tick it, and leaves out kept ones', async () => {
    const twoDaysAgo = addDays(TODAY, -2);
    await dayLogRepo.ensure(twoDaysAgo);
    await dayLogRepo.update(twoDaysAgo, {
      quests: [
        { id: 'p1', text: 'Email the professor', done: false, by: 'talk' },
        { id: 'p2', text: 'Pay the gym', done: true, by: 'talk' },
        { id: 'q1', text: 'A letter quest of that day', done: false },
      ],
    });
    await datedRepo.add({ text: 'Phone bill', date: addDays(TODAY, 2), kind: 'bill' });
    renderTile();
    await waitFor(() => expect(screen.getAllByTestId('upcoming-row').length).toBe(2));
    expect(rowTexts()[0]).toContain('Email the professor');
    expect(rowTexts()[0]).toContain('promised, 2 days late');
    expect(rowTexts().join(' ')).not.toContain('Pay the gym');
    expect(rowTexts().join(' ')).not.toContain('A letter quest of that day');
    fireEvent.click(screen.getByLabelText('Done: Email the professor'));
    await waitFor(async () => expect((await dayLogRepo.get(twoDaysAgo))?.quests?.find((q) => q.id === 'p1')?.done).toBe(true));
    await waitFor(() => expect(screen.getAllByTestId('upcoming-row').length).toBe(1));
  });
});
