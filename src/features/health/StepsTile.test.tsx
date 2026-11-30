import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { dayLogRepo, profileRepo, resetAll } from '@/data/repo';
import { todayKey } from '@/lib/dates';
import { StepsTile } from './StepsTile';

describe('StepsTile', () => {
  beforeEach(async () => {
    await resetAll();
    await profileRepo.ensure('Test');
  });

  it('files a copied Health line with one tap', async () => {
    const date = todayKey(4);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: vi.fn().mockResolvedValue('health steps=6543') } });
    render(<MemoryRouter><StepsTile date={date} /></MemoryRouter>);
    fireEvent.click(await screen.findByTestId('steps-paste'));
    await waitFor(async () => expect((await dayLogRepo.get(date))?.steps).toBe(6543));
    expect(await screen.findByTestId('steps-said')).toHaveTextContent(/Filed from Health/);
  });

  it('says so when what was copied is not a Health line', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: vi.fn().mockResolvedValue('hello') } });
    render(<MemoryRouter><StepsTile date={todayKey(4)} /></MemoryRouter>);
    fireEvent.click(await screen.findByTestId('steps-paste'));
    expect(await screen.findByTestId('steps-said')).toHaveTextContent(/not a Health line/);
  });
});
