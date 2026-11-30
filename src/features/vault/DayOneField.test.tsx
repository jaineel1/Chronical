import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { profileRepo, resetAll } from '@/data/repo';
import { addDays, dayNumber, todayKey } from '@/lib/dates';
import { DayOneField } from './DayOneField';

describe('Day 1 was', () => {
  beforeEach(async () => {
    await resetAll();
    await profileRepo.ensure('Test');
  });

  it('moves the start so today is Day 2', async () => {
    render(<DayOneField />);
    const input = await screen.findByTestId('day-one');
    fireEvent.change(input, { target: { value: addDays(todayKey(4), -1) } });
    await waitFor(async () => expect(dayNumber((await profileRepo.get())!.startedAt, 4)).toBe(2));
    expect(await screen.findByText(/Today is Day 2\./)).toBeInTheDocument();
  });

  it('refuses a day after today', async () => {
    render(<DayOneField />);
    const before = (await profileRepo.get())!.startedAt;
    fireEvent.change(await screen.findByTestId('day-one'), { target: { value: addDays(todayKey(4), 3) } });
    expect((await profileRepo.get())!.startedAt).toBe(before);
  });
});
