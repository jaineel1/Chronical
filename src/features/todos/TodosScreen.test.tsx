import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ShellProvider } from '@/app/shellContext';
import { profileRepo, resetAll } from '@/data/repo';
import { todoRepo } from '@/data/todoRepo';
import { TodosScreen, weekStart } from './TodosScreen';

const TODAY = '2026-11-25'; // a Wednesday

function renderScreen() {
  return render(
    <MemoryRouter>
      <ShellProvider>
        <TodosScreen />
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

describe('TodosScreen', () => {
  it('starts the week on Monday', () => {
    expect(weekStart(TODAY)).toBe('2026-11-23');
    expect(weekStart('2026-11-29')).toBe('2026-11-23');
    expect(weekStart('2026-11-23')).toBe('2026-11-23');
  });

  it('invites the first one, adds by hand and refuses a twin', async () => {
    renderScreen();
    await screen.findByTestId('todo-empty');
    fireEvent.change(screen.getByTestId('todo-add-text'), { target: { value: 'Call the bank' } });
    fireEvent.submit(screen.getByTestId('todo-add'));
    expect(await screen.findByTestId('todo-group-none')).toHaveTextContent('Call the bank');
    fireEvent.change(screen.getByTestId('todo-add-text'), { target: { value: 'call the bank' } });
    fireEvent.submit(screen.getByTestId('todo-add'));
    expect(await screen.findByText('Already on the list: Call the bank')).toBeTruthy();
    expect(await todoRepo.open()).toHaveLength(1);
  });

  it('shows late first, ticks, edits in place, removes with undo', async () => {
    await todoRepo.add({ text: 'Renew bike insurance', list: 'errands', due: '2026-11-23' });
    await todoRepo.add({ text: 'Buy printer ink', list: 'errands' });
    renderScreen();
    const late = await screen.findByTestId('todo-group-late');
    expect(late).toHaveTextContent('2 days late');
    fireEvent.click(within(late).getByLabelText('Done: Renew bike insurance'));
    expect(await screen.findByTestId('todo-done')).toHaveTextContent('Renew bike insurance');

    fireEvent.click(screen.getByRole('button', { name: 'Edit Buy printer ink' }));
    const edit = await screen.findByTestId('todo-edit');
    fireEvent.change(within(edit).getByTestId('todo-edit-text'), { target: { value: 'Buy black printer ink' } });
    fireEvent.change(within(edit).getByTestId('todo-edit-list'), { target: { value: 'Shop' } });
    fireEvent.click(within(edit).getByTestId('todo-edit-save'));
    expect(await screen.findByTestId('todo-group-shop')).toHaveTextContent('Buy black printer ink');

    fireEvent.click(screen.getByRole('button', { name: 'Edit Buy black printer ink' }));
    fireEvent.click(await screen.findByTestId('todo-remove'));
    expect(await screen.findByTestId('todo-removed')).toHaveTextContent('Removed: Buy black printer ink');
    await waitFor(async () => expect(await todoRepo.open()).toHaveLength(0));
    fireEvent.click(screen.getByTestId('todo-undo'));
    expect(await screen.findByTestId('todo-group-shop')).toHaveTextContent('Buy black printer ink');
  });
});
