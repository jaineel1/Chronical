import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ShellProvider } from '@/app/shellContext';
import { pageRepo } from '@/data/pageRepo';
import { profileRepo, resetAll } from '@/data/repo';
import { NotebookScreen } from './NotebookScreen';

function renderAt(path: string) {
  return render(
    <ShellProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="notebook/*" element={<NotebookScreen />} />
        </Routes>
      </MemoryRouter>
    </ShellProvider>,
  );
}

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('NotebookScreen: the list', () => {
  it('invites a first page when there are none', async () => {
    renderAt('/notebook');
    expect(await screen.findByTestId('notebook-empty')).toHaveTextContent('Ask Claude');
  });

  it('lists pinned first, says who wrote each, and keeps put-away pages apart', async () => {
    await pageRepo.save({ title: 'Agency leads', body: 'x', summary: 'Who is in talks.', area: 'work', by: 'you' });
    const { page: pinned } = await pageRepo.save({ title: 'Training program', body: 'x', area: 'body', by: 'claude' });
    await pageRepo.update(pinned.id, { pinned: true });
    const { page: old } = await pageRepo.save({ title: 'Old split', body: 'x', by: 'claude' });
    await pageRepo.archive(old.id);
    renderAt('/notebook');
    await waitFor(() => expect(screen.getAllByTestId('page-row')).toHaveLength(2));
    const rows = screen.getAllByTestId('page-row');
    expect(rows[0]).toHaveTextContent('Training programPinned');
    expect(within(rows[0]!).getByTestId('page-row-meta')).toHaveTextContent('Body, Claude, today');
    expect(within(rows[1]!).getByTestId('page-row-meta')).toHaveTextContent('Work, You, today');
    const away = await screen.findByTestId('put-away');
    fireEvent.click(within(away).getByRole('button', { name: 'Bring back Old split' }));
    await waitFor(() => expect(screen.getAllByTestId('page-row')).toHaveLength(3));
  });

  it('starts a page as his, and refuses a title that is taken', async () => {
    await pageRepo.save({ title: 'Books to read', body: 'x', by: 'claude' });
    renderAt('/notebook');
    fireEvent.click(await screen.findByTestId('new-page'));
    fireEvent.change(screen.getByTestId('page-title'), { target: { value: 'books to read' } });
    fireEvent.click(screen.getByTestId('page-save'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Write something on the page first.');
    fireEvent.change(screen.getByTestId('page-text'), { target: { value: '- Deep Work' } });
    fireEvent.click(screen.getByTestId('page-save'));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('There is already a page called Books to read.'));
    fireEvent.change(screen.getByTestId('page-title'), { target: { value: 'Things to buy' } });
    fireEvent.click(screen.getByTestId('page-save'));
    expect(await screen.findByTestId('page-meta')).toHaveTextContent('You, today');
    expect((await pageRepo.byTitle('Things to buy'))?.by).toBe('you');
  });
});

describe('NotebookScreen: one page', () => {
  it('renders a table as stacked rows', async () => {
    const { page } = await pageRepo.save({ title: 'Agency leads', body: '## Leads\n| Lead | Stage | Next step |\n| --- | --- | --- |\n| Dental clinic | Proposal sent | Call on Thursday |', by: 'you' });
    renderAt(`/notebook/${page.id}`);
    const table = await screen.findByTestId('page-table');
    expect(table).toHaveTextContent('Dental clinicStage: Proposal sentNext step: Call on Thursday');
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Leads');
  });

  it('an edit saves as his; pin toggles; delete takes two presses', async () => {
    const { page } = await pageRepo.save({ title: 'Training program', body: '- Dips', by: 'claude' });
    renderAt(`/notebook/${page.id}`);
    expect(await screen.findByTestId('page-meta')).toHaveTextContent('Claude, today');
    fireEvent.click(screen.getByTestId('page-edit'));
    fireEvent.change(screen.getByTestId('page-text'), { target: { value: '- Incline press' } });
    fireEvent.keyDown(screen.getByTestId('page-text'), { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(screen.getByTestId('page-meta')).toHaveTextContent('You, today'));
    expect(screen.getByTestId('page-body')).toHaveTextContent('Incline press');
    expect(await pageRepo.get(page.id)).toMatchObject({ body: '- Incline press', by: 'you' });

    fireEvent.click(screen.getByTestId('page-edit'));
    fireEvent.change(screen.getByTestId('page-text'), { target: { value: 'not kept' } });
    fireEvent.keyDown(screen.getByTestId('page-text'), { key: 'Escape' });
    expect(await screen.findByTestId('page-body')).toHaveTextContent('Incline press');

    fireEvent.click(screen.getByTestId('page-pin'));
    await waitFor(() => expect(screen.getByTestId('page-pin')).toHaveTextContent('Unpin'));
    expect((await pageRepo.get(page.id))?.pinned).toBe(true);

    fireEvent.click(screen.getByTestId('page-delete'));
    expect(await pageRepo.get(page.id)).toBeDefined();
    fireEvent.click(screen.getByTestId('page-delete-confirm'));
    await waitFor(async () => expect(await pageRepo.get(page.id)).toBeUndefined());
  });

  it('says so when the page is gone', async () => {
    renderAt('/notebook/nope');
    expect(await screen.findByTestId('page-gone')).toBeInTheDocument();
  });
});
