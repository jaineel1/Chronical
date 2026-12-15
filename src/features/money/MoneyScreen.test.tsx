import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ShellProvider } from '@/app/shellContext';
import { db } from '@/data/db';
import { profileRepo, resetAll } from '@/data/repo';
import { spendRepo } from '@/data/spendRepo';
import { DEFAULT_ROLLOVER_HOUR, monthKey, todayKey } from '@/lib/dates';
import { MoneyScreen } from './MoneyScreen';

const today = () => todayKey(DEFAULT_ROLLOVER_HOUR);

function renderScreen(path = '/money') {
  return render(
    <ShellProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="money/*" element={<MoneyScreen />} />
        </Routes>
      </MemoryRouter>
    </ShellProvider>,
  );
}

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('MoneyScreen', () => {
  it('invites a line when the month is empty, and adds one by hand', async () => {
    renderScreen();
    expect(await screen.findByText(/Add what you spent today/)).toBeTruthy();
    fireEvent.click(screen.getByTestId('money-add'));
    fireEvent.change(screen.getByTestId('money-amount'), { target: { value: '0' } });
    fireEvent.submit(screen.getByTestId('money-form'));
    expect(await screen.findByRole('alert')).toBeTruthy();
    fireEvent.change(screen.getByTestId('money-amount'), { target: { value: '1250' } });
    fireEvent.change(screen.getByTestId('money-category'), { target: { value: 'Fuel' } });
    fireEvent.submit(screen.getByTestId('money-form'));
    await waitFor(() => expect(screen.getByTestId('money-out').textContent).toBe('₹1,250'));
    const row = (await db.spends.toArray())[0];
    expect(row).toMatchObject({ amount: 1250, category: 'fuel', by: 'you', date: today() });
  });

  it('shows totals, budget left, edits a line in place and undoes a remove', async () => {
    await profileRepo.updateSettings({ monthBudget: 5000 });
    await spendRepo.add({ date: today(), amount: 400, category: 'food' });
    await new Promise((r) => setTimeout(r, 5)); // a later createdAt: listed second, so the first Edit is the food line
    await spendRepo.add({ date: today(), amount: 30000, kind: 'in', category: 'client' });
    renderScreen();
    await waitFor(() => expect(screen.getByTestId('money-left').textContent).toBe('₹4,600'));
    expect(screen.getByTestId('money-in').textContent).toBe('₹30,000');
    expect(screen.getAllByTestId('money-category-row')).toHaveLength(1);

    fireEvent.click(screen.getAllByTestId('money-edit')[0]!);
    fireEvent.change(screen.getByTestId('money-amount'), { target: { value: '450' } });
    fireEvent.submit(screen.getByTestId('money-form'));
    await waitFor(() => expect(screen.getByTestId('money-out').textContent).toBe('₹450'));

    fireEvent.click(screen.getAllByTestId('money-edit')[0]!);
    fireEvent.click(screen.getByTestId('money-remove'));
    await waitFor(() => expect(screen.getByTestId('money-out').textContent).toBe('₹0'));
    fireEvent.click(screen.getByTestId('money-undo'));
    await waitFor(() => expect(screen.getByTestId('money-out').textContent).toBe('₹450'));
  });

  it('sets and clears the budget', async () => {
    renderScreen();
    fireEvent.click(await screen.findByTestId('money-budget'));
    fireEvent.change(screen.getByTestId('money-budget-input'), { target: { value: '20000' } });
    fireEvent.submit(screen.getByTestId('money-budget-form'));
    await waitFor(async () => expect((await profileRepo.get())?.settings.monthBudget).toBe(20000));
    expect(await screen.findByText('Budget ₹20,000 a month.')).toBeTruthy();
    fireEvent.click(screen.getByTestId('money-budget'));
    fireEvent.change(screen.getByTestId('money-budget-input'), { target: { value: '' } });
    fireEvent.submit(screen.getByTestId('money-budget-form'));
    await waitFor(async () => expect((await profileRepo.get())?.settings.monthBudget).toBeUndefined());
  });

  it('opens an earlier month from its path, with next back to this month', async () => {
    await spendRepo.add({ date: '2025-03-10', amount: 99, category: 'books' });
    renderScreen('/money/2025-03');
    const month = await screen.findByTestId('money-month');
    expect(within(month).getByTestId('money-month-name').textContent).toBe('March 2025');
    await waitFor(() => expect(screen.getByTestId('money-out').textContent).toBe('₹99'));
    expect(screen.getByTestId('money-next').getAttribute('href')).toBe('/money/2025-04');
    expect(monthKey(today()) > '2025-03').toBe(true);
  });
});
