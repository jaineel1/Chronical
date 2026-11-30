import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { datedRepo } from '@/data/datedRepo';
import { pageRepo } from '@/data/pageRepo';
import { profileRepo, resetAll, routineRepo } from '@/data/repo';
import { trackerRepo } from '@/data/trackerRepo';
import { addDays, todayKey } from '@/lib/dates';
import { goalRepo } from '@/features/editors/lib/repos';
import { AreasTile } from './AreasTile';

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('life areas tile', () => {
  it('shows set and empty areas, lists names in the sheet, and sends the line for an area', async () => {
    await goalRepo.save({ title: 'An emergency fund of six months, kept in a separate account', pillar: 'WORK', why: '', status: 'active', area: 'money' }, [], []);
    await goalRepo.save({ title: 'Parked plan', pillar: 'BODY', why: '', status: 'paused' }, [], []);
    await routineRepo.create({ name: 'Gym', pillar: 'BODY', subStat: 'Strength', weight: 3, days: [], upside: '', cost: '', streak: 0, shields: 1, archived: false, sortOrder: 0 });
    await routineRepo.create({ name: 'Old call', pillar: 'MIND', subStat: 'Connection', weight: 1, days: [], upside: '', cost: '', streak: 0, shields: 1, archived: true, sortOrder: 1 });
    const onTalk = vi.fn();
    render(<AreasTile onTalk={onTalk} />, { wrapper: MemoryRouter });
    const tile = await screen.findByTestId('tile-areas');
    await waitFor(() => expect(tile).toHaveTextContent('2 of 11 set'));
    expect(screen.getByTestId('area-money')).toHaveAttribute('data-set', 'yes');
    expect(screen.getByTestId('area-body')).toHaveAttribute('data-set', 'yes');
    expect(screen.getByTestId('area-people')).toHaveAttribute('data-set', 'no');
    expect(screen.getByTestId('area-home')).toHaveTextContent('Home, nothing set');

    fireEvent.click(screen.getByTestId('tile-areas-open'));
    const money = await screen.findByTestId('area-detail-money');
    expect(money).toHaveTextContent('An emergency fund of six months');
    expect(money).toHaveTextContent('1 goal');
    expect(screen.getByTestId('area-detail-body')).toHaveTextContent('Gym');
    expect(screen.getByTestId('area-detail-body')).not.toHaveTextContent('Parked plan');
    expect(screen.getByTestId('area-detail-people')).toHaveTextContent('nothing set');

    fireEvent.click(screen.getByTestId('area-talk-money'));
    await waitFor(() => expect(onTalk).toHaveBeenCalledWith("Let's work on my money"));
    expect(screen.queryByTestId('detail-areas')).toBeNull();
  });

  it('shows what trackers, pages and dated items hold for an area, each a link, without counting them as set', async () => {
    const today = todayKey(4);
    const { tracker } = await trackerRepo.ensure({ name: 'Savings', unit: 'INR', area: 'money' });
    await trackerRepo.ensure({ name: 'Budget left', area: 'money' });
    const { page } = await pageRepo.save({ title: 'OS revision plan', body: 'Chapters 1 to 6', area: 'learning', by: 'claude' });
    await datedRepo.add({ text: 'OS mid-sem', date: addDays(today, 11), area: 'learning' });
    await datedRepo.add({ text: 'OS quiz', date: addDays(today, 20), area: 'learning' });
    await datedRepo.add({ text: 'Rent', date: addDays(today, -2), area: 'home' });
    render(<AreasTile onTalk={vi.fn()} />, { wrapper: MemoryRouter });
    const tile = await screen.findByTestId('tile-areas');
    await waitFor(() => expect(tile).toHaveTextContent('0 of 11 set'));

    fireEvent.click(screen.getByTestId('tile-areas-open'));
    const learning = await screen.findByTestId('area-links-learning');
    expect(learning).toHaveTextContent('1 page, next: OS mid-sem in 11 days');
    expect(learning.querySelector('[data-testid="area-link-pages"]')).toHaveAttribute('href', `/notebook/${page.id}`);
    expect(learning.querySelector('[data-testid="area-link-next"]')).toHaveAttribute('href', '/upcoming');
    const money = screen.getByTestId('area-links-money');
    expect(money).toHaveTextContent('2 trackers');
    expect(money.querySelector('a')).toHaveAttribute('href', '/trackers');
    expect(tracker.id).toBeTruthy();
    expect(screen.getByTestId('area-links-home')).toHaveTextContent('late: Rent 2 days late');
    expect(screen.queryByTestId('area-links-people')).toBeNull();
    // Still only goals and routines make an area set.
    expect(screen.getByTestId('detail-areas')).toHaveTextContent('0 of 11 set');
  });
});
