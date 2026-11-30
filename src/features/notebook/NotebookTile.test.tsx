import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { db } from '@/data/db';
import { pageRepo } from '@/data/pageRepo';
import { profileRepo, resetAll } from '@/data/repo';
import { NotebookTile } from './NotebookTile';

const renderTile = () =>
  render(
    <MemoryRouter>
      <NotebookTile className="col-span-2" />
    </MemoryRouter>,
  );

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('NotebookTile', () => {
  it('renders nothing with no pages', async () => {
    const { container } = renderTile();
    await new Promise((r) => setTimeout(r, 50));
    expect(container.innerHTML).toBe('');
  });

  it('shows the count and the three most recently written, pinned or not', async () => {
    const day = 86_400_000;
    for (const [i, t] of ['D', 'C', 'B', 'A'].entries()) {
      const { page } = await pageRepo.save({ title: t, body: 'b', by: 'claude' });
      const iso = new Date(Date.now() - (3 - i) * 2 * day).toISOString();
      await db.pages.put({ ...page, writtenAt: iso, pinned: t === 'D' });
    }
    renderTile();
    await waitFor(() => expect(screen.getAllByTestId('tile-page')).toHaveLength(3));
    expect(screen.getByTestId('tile-notebook')).toHaveTextContent('4 pages');
    expect(screen.getAllByTestId('tile-page').map((e) => e.textContent)).toEqual(['Atoday', 'B2 days ago', 'C4 days ago']);
    expect(screen.getAllByTestId('tile-page')[0]).toHaveAttribute('href', expect.stringMatching(/^\/notebook\//));
  });
});
