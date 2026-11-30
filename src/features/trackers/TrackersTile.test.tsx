import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { profileRepo, resetAll } from '@/data/repo';
import { trackerRepo } from '@/data/trackerRepo';
import { addDays, todayKey } from '@/lib/dates';
import { TrackersTile } from './TrackersTile';

const renderTile = () =>
  render(
    <MemoryRouter>
      <TrackersTile className="col-span-2" />
    </MemoryRouter>,
  );

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('TrackersTile', () => {
  it('renders nothing with no trackers', async () => {
    const { container } = renderTile();
    await new Promise((r) => setTimeout(r, 50));
    expect(container.innerHTML).toBe('');
  });

  it('shows the four most recently updated, with the change coloured by better and a pace line', async () => {
    const today = todayKey();
    for (const [i, name] of ['E', 'D', 'C', 'B', 'A'].entries()) {
      const { tracker } = await trackerRepo.ensure({ name, unit: 'kg', better: name === 'E' ? 'down' : 'up', target: name === 'E' ? 60 : undefined, targetDate: name === 'E' ? addDays(today, 30) : undefined });
      await trackerRepo.addEntry(tracker.id, { date: addDays(today, -10), value: 70 });
      await trackerRepo.addEntry(tracker.id, { date: addDays(today, -i), value: 72 });
    }
    renderTile();
    await waitFor(() => expect(screen.getAllByTestId('tile-tracker')).toHaveLength(4));
    const names = screen.getAllByTestId('tile-tracker').map((a) => a.textContent ?? '');
    expect(names[0]).toMatch(/^A: last 72 kg/);
    expect(names.some((n) => n.startsWith('E:'))).toBe(false);
    expect(screen.getAllByText(/^\+2 in \d+ days$/)[0]!.className).toMatch(/text-good/);
    expect(screen.getAllByTestId('tile-tracker')[0]!.getAttribute('href')).toMatch(/^\/trackers\//);
  });

  it('a lower-is-better tracker going up is bad, and its pace shows', async () => {
    const today = todayKey();
    const { tracker } = await trackerRepo.ensure({ name: 'Waist', unit: 'cm', better: 'down', target: 70, targetDate: addDays(today, 30) });
    await trackerRepo.addEntry(tracker.id, { date: addDays(today, -10), value: 74 });
    await trackerRepo.addEntry(tracker.id, { date: today, value: 75 });
    renderTile();
    await waitFor(() => expect(screen.getByText('+1 in 10 days').className).toMatch(/text-bad/));
    expect(screen.getByText(/^Behind: needs -1.17 a week$/)).toBeTruthy();
  });
});
