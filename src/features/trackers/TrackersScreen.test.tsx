import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ShellProvider } from '@/app/shellContext';
import { dayLogRepo, profileRepo, resetAll } from '@/data/repo';
import { trackerRepo } from '@/data/trackerRepo';
import type { Tracker } from '@/data/types';
import { addDays, todayKey } from '@/lib/dates';
import { TrackersScreen } from './TrackersScreen';
import { checkReading } from './ui/TrackerDetail';
import { formOf, settingsChanges } from './ui/TrackerSettings';

function renderAt(path: string) {
  return render(
    <ShellProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="trackers/*" element={<TrackersScreen />} />
        </Routes>
      </MemoryRouter>
    </ShellProvider>,
  );
}

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('checks', () => {
  const today = '2026-11-26';
  it('a reading needs a number on a day that is not ahead', () => {
    expect(checkReading('72,5', today, today)).toEqual({ value: 72.5, date: today });
    expect(checkReading('', today, today)).toBe('Write the number first.');
    expect(checkReading('abc', today, today)).toMatch(/not a number/);
    expect(checkReading('70', '2026-11-27', today)).toMatch(/day ahead/);
  });

  it('settings change only what changed, refuse a taken name, and date the target', () => {
    const t = { id: 'a', name: 'Bench press', unit: 'kg', better: 'up', createdAt: '', updatedAt: '' } as Tracker;
    const other = { ...t, id: 'b', name: 'Squat' } as Tracker;
    expect(settingsChanges(t, formOf(t), [t, other], today)).toEqual({});
    expect(settingsChanges(t, { ...formOf(t), name: 'squat' }, [t, other], today)).toMatch(/already a tracker called squat/);
    expect(settingsChanges(t, { ...formOf(t), target: 'x' }, [t], today)).toMatch(/not a number/);
    expect(settingsChanges(t, { ...formOf(t), targetDate: '2027-03-01' }, [t], today)).toMatch(/needs a target number/);
    expect(settingsChanges(t, { ...formOf(t), target: '80', targetDate: '2027-03-01', better: '' }, [t], today)).toEqual({ target: 80, targetDate: '2027-03-01', targetFrom: today, better: undefined });
  });
});

describe('TrackersScreen', () => {
  it('lists trackers, and the empty list invites the first one', async () => {
    renderAt('/trackers');
    await screen.findByTestId('trackers-empty');
    const { tracker } = await trackerRepo.ensure({ name: 'Bench press', unit: 'kg' });
    await trackerRepo.addEntry(tracker.id, { date: todayKey(), value: 70 });
    const row = await screen.findByTestId('tracker-row');
    expect(row.textContent).toMatch(/Bench press70 kg/);
  });

  it('adds a reading with no model call, and the facts change; delete takes two steps', async () => {
    const today = todayKey();
    const { tracker } = await trackerRepo.ensure({ name: 'Bench press', unit: 'kg', better: 'up' });
    await trackerRepo.addEntry(tracker.id, { date: addDays(today, -7), value: 65, note: '8 8 7' });
    renderAt(`/trackers/${tracker.id}`);
    await waitFor(() => expect(screen.getByTestId('fact-last').textContent).toMatch(/^65 kg/));
    const form = screen.getByTestId('add-reading');
    fireEvent.change(within(form).getByLabelText('Value (kg)'), { target: { value: 'seventy' } });
    fireEvent.submit(form);
    await within(form).findByText(/not a number/);
    fireEvent.change(within(form).getByLabelText('Value (kg)'), { target: { value: '70' } });
    fireEvent.change(within(form).getByLabelText('Note'), { target: { value: '6 6 5' } });
    fireEvent.submit(form);
    await waitFor(() => expect(screen.getByTestId('fact-last').textContent).toBe('70 kg, today, 6 6 5'));
    expect(screen.getByTestId('fact-trend').textContent).toBe('+5 in 7 days (from 65)');
    expect(screen.getAllByTestId('reading')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: /Delete 70 on/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete for good' }));
    await waitFor(() => expect(screen.getAllByTestId('reading')).toHaveLength(1));
  });

  it('a tracker read from the day log has no add or edit of readings', async () => {
    const today = todayKey();
    await dayLogRepo.update(today, { weightKg: 74.2 });
    const { tracker } = await trackerRepo.ensureSource('weightKg', { name: 'Weight', unit: 'kg' });
    renderAt(`/trackers/${tracker.id}`);
    await waitFor(() => expect(screen.getByTestId('fact-last').textContent).toMatch(/^74.2 kg, today/));
    expect(screen.queryByTestId('add-reading')).toBeNull();
    expect(screen.getByText(/comes from each day's weight number/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Edit/ })).toBeNull();
  });
});
