import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { profileRepo, resetAll } from '@/data/repo';
import { dayNumber } from '@/lib/dates';
import { DayOneField } from './DayOneField';

describe('Today is day', () => {
  beforeEach(async () => {
    await resetAll();
    await profileRepo.ensure('Test');
  });

  it('makes today Day 2 only when Set is pressed', async () => {
    render(<DayOneField />);
    const input = await screen.findByTestId('day-number');
    // The field fills in from the profile once it has loaded; type only after that, or the load wins.
    await waitFor(() => expect(input).toHaveValue('1'));
    fireEvent.change(input, { target: { value: '2' } });
    expect(dayNumber((await profileRepo.get())!.startedAt, 4)).toBe(1);
    await waitFor(() => expect(screen.getByTestId('day-number-set')).toBeEnabled());
    fireEvent.click(screen.getByTestId('day-number-set'));
    await waitFor(async () => expect(dayNumber((await profileRepo.get())!.startedAt, 4)).toBe(2), { timeout: 4000 });
  });

  it('refuses zero, words and absurd numbers', async () => {
    render(<DayOneField />);
    const input = await screen.findByTestId('day-number');
    for (const v of ['0', 'two', '99999', '-3']) {
      fireEvent.change(input, { target: { value: v } });
      expect(screen.getByTestId('day-number-set')).toBeDisabled();
    }
  });
});
