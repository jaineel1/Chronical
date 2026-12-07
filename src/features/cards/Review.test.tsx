import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ShellProvider } from '@/app/shellContext';
import { cardRepo } from '@/data/cardRepo';
import { dayLogRepo, profileRepo, resetAll } from '@/data/repo';
import { addDays, todayKey } from '@/lib/dates';
import { CardsScreen } from './CardsScreen';
import { CardsTile } from './CardsTile';

function renderAt(path: string) {
  return render(
    <ShellProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/cards/*" element={<CardsScreen />} />
          <Route path="/" element={<CardsTile date={todayKey()} />} />
        </Routes>
      </MemoryRouter>
    </ShellProvider>,
  );
}

const question = () => screen.getByTestId('review-question').textContent;

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('CardsTile', () => {
  it('renders nothing with no cards', async () => {
    const { container } = renderAt('/');
    await new Promise((r) => setTimeout(r, 50));
    expect(container.innerHTML).toBe('');
  });

  it('shows what is due and the time, then what comes next', async () => {
    const today = todayKey();
    const { added } = await cardRepo.addMany(
      Array.from({ length: 8 }, (_, i) => ({ deck: 'OS', front: `Q${i}`, back: 'A' })),
      today,
    );
    renderAt('/');
    await waitFor(() => expect(screen.getByTestId('tile-cards-line').textContent).toBe('8 due, about 2 minutes'));
    expect(screen.getByTestId('tile-cards-review').getAttribute('href')).toBe('/cards/review');
    for (const c of added) await cardRepo.put({ ...c, due: addDays(today, 1) });
    await waitFor(() => expect(screen.getByTestId('tile-cards-line').textContent).toBe('Nothing due. Next: 8 tomorrow.'));
    expect(screen.queryByTestId('tile-cards-review')).toBeNull();
  });
});

describe('the review', () => {
  it('asks each due card, sends a forgotten one to the end, and writes every grade at once', async () => {
    const today = todayKey();
    await cardRepo.addMany([{ deck: 'OS', front: 'One?', back: 'First' }], today);
    await new Promise((r) => setTimeout(r, 5)); // a later createdAt: asked second
    await cardRepo.addMany([{ deck: 'OS', front: 'Two?', back: 'Second' }], today);
    renderAt('/cards/review');
    await waitFor(() => expect(question()).toBe('One?'));
    expect(screen.getByTestId('review-progress').textContent).toBe('1 of 2');
    expect(screen.queryByTestId('review-answer')).toBeNull();

    // The key listener is attached in an effect that can run a tick after the question is on screen,
    // so press until it lands (a second press on a shown answer does nothing).
    await waitFor(() => {
      fireEvent.keyDown(window, { key: ' ' });
      expect(screen.getByTestId('review-answer').textContent).toBe('First');
    });
    expect(screen.getByTestId('grade-good').textContent).toBe('Good2 d');
    fireEvent.keyDown(window, { key: '1' }); // again
    await waitFor(() => expect(question()).toBe('Two?'));
    expect(screen.getByTestId('review-progress').textContent).toBe('2 of 3');
    expect((await dayLogRepo.get(today))?.cardsReviewed).toEqual({ again: 1, hard: 0, good: 0, easy: 0 });

    fireEvent.click(screen.getByTestId('review-show'));
    fireEvent.click(screen.getByTestId('grade-easy'));
    await waitFor(() => expect(question()).toBe('One?'));
    expect(screen.getByTestId('review-progress').textContent).toBe('3 of 3');

    fireEvent.keyDown(window, { key: 'Enter' });
    fireEvent.keyDown(window, { key: '3' });
    await waitFor(() => expect(screen.getByTestId('review-done').textContent).toMatch(/^2 reviewed, 2 recalled\. Next: 1 in 2 days\./));
    expect((await dayLogRepo.get(today))?.cardsReviewed).toEqual({ again: 1, hard: 0, good: 1, easy: 1 });
    const cards = await cardRepo.list();
    expect(cards.map((c) => c.due).sort()).toEqual([addDays(today, 2), addDays(today, 4)]);
  });

  it('only the deck asked for, and says so when nothing is due', async () => {
    const today = todayKey();
    await cardRepo.addMany([{ deck: 'OS', front: 'One?', back: 'A' }, { deck: 'CN', front: 'Net?', back: 'B' }], today);
    renderAt('/cards/review?deck=CN');
    await waitFor(() => expect(question()).toBe('Net?'));
    expect(screen.getByTestId('review-progress').textContent).toBe('1 of 1');
  });

  it('with nothing due it ends at once', async () => {
    renderAt('/cards/review');
    await waitFor(() => expect(screen.getByTestId('review-done').textContent).toMatch(/^Nothing due right now/));
  });
});

describe('the deck screen', () => {
  it('edits, suspends and deletes in two steps', async () => {
    const today = todayKey();
    await cardRepo.addMany([{ deck: 'OS', front: 'One?', back: 'A' }], today);
    renderAt('/cards/deck/OS');
    await waitFor(() => expect(screen.getAllByTestId('deck-card')).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Edit: One?' }));
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'Uno?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await cardRepo.list())[0]!.front).toBe('Uno?'));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit: Uno?' }));
    fireEvent.click(screen.getByRole('button', { name: 'Suspend' }));
    await waitFor(async () => expect((await cardRepo.list())[0]!.suspended).toBe(true));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit: Uno?' }));
    fireEvent.click(screen.getByTestId('card-delete'));
    expect(await cardRepo.list()).toHaveLength(1);
    fireEvent.click(screen.getByTestId('card-delete-sure'));
    await waitFor(() => expect(screen.getByTestId('deck-empty')).toBeTruthy());
    expect(await cardRepo.list()).toHaveLength(0);
  });

  it('adds a card by hand on the overview', async () => {
    renderAt('/cards');
    await waitFor(() => expect(screen.getByTestId('cards-empty')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Deck'), { target: { value: 'Networks' } });
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'What does ARP resolve?' } });
    fireEvent.change(screen.getByLabelText('Answer'), { target: { value: 'IP to MAC.' } });
    fireEvent.submit(screen.getByTestId('add-card'));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Added to Networks. It is due today.'));
    expect((await cardRepo.list())[0]).toMatchObject({ deck: 'Networks', from: 'you' });
    await waitFor(() => expect(screen.getByTestId('cards-due-line').textContent).toBe('1 due, about 1 minute'));
  });
});
