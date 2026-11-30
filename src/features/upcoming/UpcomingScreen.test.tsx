import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ShellProvider } from '@/app/shellContext';
import { datedRepo } from '@/data/datedRepo';
import { profileRepo, resetAll } from '@/data/repo';
import { UpcomingScreen, readDraft } from './UpcomingScreen';

const TODAY = '2026-11-25'; // a Wednesday

function renderScreen() {
  return render(
    <MemoryRouter>
      <ShellProvider>
        <UpcomingScreen />
      </ShellProvider>
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00`));
  await resetAll();
  await profileRepo.ensure('Jai');
});

afterEach(() => {
  vi.useRealTimers();
});

describe('readDraft', () => {
  const d = { text: 'OS mid-sem', date: '2026-12-07', time: '', kind: 'exam' as const, hours: '', person: '', area: '' as const };
  it('reads a good draft and refuses a bad one', () => {
    expect(readDraft({ ...d, time: '09:30', hours: '18' })).toEqual({ ok: true, value: { text: 'OS mid-sem', date: '2026-12-07', time: '09:30', kind: 'exam', hoursLeft: 18, person: undefined, area: undefined } });
    expect(readDraft({ ...d, text: ' ' })).toEqual({ ok: false, error: 'Say what it is.' });
    expect(readDraft({ ...d, date: '' })).toEqual({ ok: false, error: 'Pick a date.' });
    expect(readDraft({ ...d, hours: '900' })).toMatchObject({ ok: false });
    expect(readDraft({ ...d, hours: 'lots' })).toMatchObject({ ok: false });
  });
});

describe('the coming-up screen', () => {
  it('adds from the form, and says what is missing', async () => {
    renderScreen();
    fireEvent.click(await screen.findByTestId('add-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Say what it is.');
    fireEvent.change(screen.getByTestId('add-text'), { target: { value: 'Booking page' } });
    fireEvent.change(screen.getByTestId('add-date'), { target: { value: '2026-11-27' } });
    fireEvent.change(screen.getByTestId('add-hours'), { target: { value: '6' } });
    fireEvent.submit(screen.getByTestId('upcoming-add'));
    const week = await screen.findByTestId('dated-section-week');
    expect(week).toHaveTextContent('Booking page');
    expect(week).toHaveTextContent('6 h of work');
    expect((await datedRepo.list())[0]).toMatchObject({ text: 'Booking page', date: '2026-11-27', hoursLeft: 6, kind: 'deadline' });
  });

  it('puts items in Late, Today, This week, Next week and months, and ticks and drops', async () => {
    await datedRepo.add({ text: 'References', date: '2026-11-23' });
    await datedRepo.add({ text: 'Clinic call', date: TODAY, time: '10:00' });
    await datedRepo.add({ text: 'Bill', date: '2026-11-29' });
    await datedRepo.add({ text: 'Meetup', date: '2026-12-03' });
    await datedRepo.add({ text: 'Exam', date: '2027-01-12' });
    renderScreen();
    await screen.findByTestId('dated-section-late');
    const titles = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(titles).toEqual(['Add something with a date', 'Late', 'Today', 'This week', 'Next week', 'January 2027']);
    fireEvent.click(screen.getByLabelText('Done: References'));
    fireEvent.click(screen.getByRole('button', { name: 'Drop Meetup' }));
    await waitFor(() => expect(screen.queryByTestId('dated-section-late')).toBeNull());
    await waitFor(() => expect(screen.queryByTestId('dated-section-next')).toBeNull());
    const closed = await screen.findByTestId('dated-closed');
    expect(closed).toHaveTextContent('Done, was Mon 23 Nov');
    fireEvent.click(within(closed).getByRole('button', { name: 'Bring back Meetup' }));
    expect(await screen.findByTestId('dated-section-next')).toHaveTextContent('Meetup');
  });

  it('edits, moves, and deletes only after a second press', async () => {
    const item = await datedRepo.add({ text: 'Booking page', date: '2026-11-27', hoursLeft: 6 });
    renderScreen();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Booking page' }));
    const sheet = await screen.findByTestId('dated-edit');
    fireEvent.change(within(sheet).getByTestId('edit-hours'), { target: { value: '4' } });
    fireEvent.click(within(sheet).getByTestId('edit-save'));
    await waitFor(async () => expect((await datedRepo.get(item.id))?.hoursLeft).toBe(4));

    fireEvent.click(screen.getByRole('button', { name: 'Move Booking page' }));
    const move = await screen.findByTestId('dated-move');
    fireEvent.change(within(move).getByTestId('move-date'), { target: { value: '2026-11-30' } });
    fireEvent.click(within(move).getByTestId('move-save'));
    await waitFor(async () => expect((await datedRepo.get(item.id))?.date).toBe('2026-11-30'));

    fireEvent.click(screen.getByRole('button', { name: 'Edit Booking page' }));
    const again = await screen.findByTestId('dated-edit');
    fireEvent.click(within(again).getByTestId('edit-delete'));
    expect(await datedRepo.get(item.id)).toBeTruthy();
    fireEvent.click(within(again).getByTestId('edit-delete-yes'));
    await waitFor(async () => expect(await datedRepo.get(item.id)).toBeUndefined());
    expect(await screen.findByTestId('upcoming-empty')).toBeInTheDocument();
  });
});
