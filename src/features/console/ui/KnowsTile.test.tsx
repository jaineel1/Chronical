import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { db } from '@/data/db';
import { profileRepo, resetAll } from '@/data/repo';
import type { Profile } from '@/data/types';
import { bookRepo } from '@/features/editors/lib/repos';
import { runRemember } from '../commands';
import { makeHost } from '../testHost';
import { KnowsDetail, KnowsTile, READ_LINE, UPDATE_READ_LINE } from './KnowsTile';

const LONG = 'Two clients and a third in talks, sleep averaging 6.1 h against a target of 8, squat up to 80 kg, and the exam in 19 days. '.repeat(3);

async function fill() {
  await runRemember(makeHost().host, {
    overall: LONG,
    areas: [
      { area: 'learning', state: 'OS exam in 19 days', next: 'Two 50-minute blocks of past papers after class' },
      { area: 'body', state: 'Squat 80 kg', next: 'Squat 3x5 at 82.5 kg on Monday' },
      { area: 'money', state: '2 clients', next: 'Send the Carecay quote' },
      { area: 'mind', state: 'Calm 2.1', next: 'Ten minutes of journaling at night' },
    ],
    picks: [
      { kind: 'book', title: 'Atomic Habits', by: 'James Clear', why: 'Gym streak broke twice this month' },
      { kind: 'book', title: 'Deep Work', by: 'Cal Newport', why: 'Study blocks keep breaking' },
      { kind: 'habit', title: 'Lights out at 23:30', why: 'Sleep at 6.1 h' },
    ],
  });
}

function renderTile(onTalk = vi.fn(), onOpen = vi.fn()) {
  render(
    <MemoryRouter>
      <KnowsTile onOpen={onOpen} onTalk={onTalk} />
    </MemoryRouter>,
  );
  return { onTalk, onOpen };
}

async function renderSheet(onTalk = vi.fn()) {
  const profile = (await profileRepo.get()) as Profile;
  const view = render(
    <MemoryRouter>
      <KnowsDetail date="2026-11-25" profile={profile} onTalk={onTalk} />
    </MemoryRouter>,
  );
  return { onTalk, rerender: async () => view.rerender(<MemoryRouter><KnowsDetail date="2026-11-25" profile={(await profileRepo.get()) as Profile} onTalk={onTalk} /></MemoryRouter>) };
}

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe("Claude's read tile", () => {
  it('invites the first read when there is none, and the button sends its line', async () => {
    const { onTalk, onOpen } = renderTile();
    const tile = await screen.findByTestId('tile-knows');
    expect(tile).toHaveTextContent("Claude's read");
    fireEvent.click(await screen.findByTestId('read-ask'));
    expect(onTalk).toHaveBeenCalledWith(READ_LINE);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('shows the overall read and the top three next moves', async () => {
    await fill();
    renderTile();
    const moves = await screen.findByTestId('read-moves');
    expect(screen.getByTestId('read-overall')).toHaveTextContent('Two clients');
    expect(within(moves).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'LearningTwo 50-minute blocks of past papers after class',
      'BodySquat 3x5 at 82.5 kg on Monday',
      'MoneySend the Carecay quote',
    ]);
    expect(screen.queryByTestId('read-ask')).toBeNull();
  });
});

describe("Claude's read sheet", () => {
  it('says what is missing when empty, and asks for the first read', async () => {
    const { onTalk } = await renderSheet();
    expect(screen.getByTestId('read-sheet-overall')).toHaveTextContent('not written yet');
    expect(screen.getByTestId('read-area-home')).toHaveTextContent('Nothing read yet.');
    fireEvent.click(screen.getByTestId('read-update'));
    expect(onTalk).toHaveBeenCalledWith(READ_LINE);
  });

  it('shows every area, groups picks by kind, and writes Keep, Dismiss and Add to my books', async () => {
    await fill();
    await bookRepo.create({ title: 'deep work', status: 'reading' });
    const { onTalk, rerender } = await renderSheet();
    expect(screen.getByTestId('read-area-body')).toHaveTextContent('Squat 80 kg');
    expect(screen.getByTestId('read-area-body')).toHaveTextContent('Next: Squat 3x5 at 82.5 kg on Monday');
    expect(screen.getByTestId('read-area-people')).toHaveTextContent('Nothing read yet.');
    expect(within(screen.getByTestId('picks-book')).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByTestId('picks-habit')).toHaveTextContent('Lights out at 23:30');

    const picks = (await profileRepo.get())!.guide!.picks;
    const atomic = picks.find((p) => p.title === 'Atomic Habits')!;
    const deep = picks.find((p) => p.title === 'Deep Work')!;
    const lights = picks.find((p) => p.kind === 'habit')!;
    // A book already in the books is not offered again.
    await waitFor(() => expect(within(screen.getByTestId(`pick-${deep.id}`)).getByTestId('pick-in-books')).toBeInTheDocument());

    fireEvent.click(within(screen.getByTestId(`pick-${atomic.id}`)).getByTestId('pick-add-book'));
    await waitFor(async () => expect(await db.books.where('status').equals('wishlist').toArray()).toMatchObject([{ title: 'Atomic Habits', author: 'James Clear' }]));
    await bookRepo.addWishlist('atomic habits');
    expect(await db.books.count()).toBe(2);

    fireEvent.click(within(screen.getByTestId(`pick-${atomic.id}`)).getByTestId('pick-keep'));
    await waitFor(async () => expect((await profileRepo.get())!.guide!.picks.find((p) => p.id === atomic.id)!.status).toBe('kept'));
    fireEvent.click(within(screen.getByTestId(`pick-${lights.id}`)).getByTestId('pick-dismiss'));
    await waitFor(async () => expect((await profileRepo.get())!.guide!.picks.find((p) => p.id === lights.id)!.status).toBe('dismissed'));
    await rerender();
    expect(screen.queryByTestId('picks-habit')).toBeNull();
    expect(screen.getByTestId('read-picks')).toHaveTextContent('1 dismissed');
    expect(screen.getByTestId(`pick-${atomic.id}`)).toHaveAttribute('data-status', 'kept');

    // What the old sheet showed stays below.
    await screen.findByTestId('knows-counts');
    expect(screen.getByLabelText('State of Me')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('read-update'));
    expect(onTalk).toHaveBeenCalledWith(UPDATE_READ_LINE);
  });
});

describe('what Claude knows, every fact', () => {
  it('lists the newest 6, and every fact with the day it was learned on request', async () => {
    await resetAll();
    const profile = await profileRepo.ensure('Jai');
    const facts = Array.from({ length: 9 }, (_, i) => ({ date: `2026-11-${String(10 + i).padStart(2, '0')}`, text: `Fact number ${i + 1}.` }));
    await db.webNodes.add({ id: 'n1', createdAt: 'x', updatedAt: 'x', type: 'topic', label: 'Agency', summaryMd: '', facts, firstSeen: '2026-11-10', lastSeen: '2026-11-18', mentions: 9, importance: 3 });
    const { MindWebDetail } = await import('./KnowsTile');
    render(
      <MemoryRouter>
        <MindWebDetail date="2026-11-29" profile={profile} />
      </MemoryRouter>,
    );
    const learned = await screen.findByTestId('learned');
    expect(within(learned).getAllByRole('listitem')).toHaveLength(6);
    fireEvent.click(screen.getByTestId('all-facts'));
    const items = within(learned).getAllByRole('listitem');
    expect(items).toHaveLength(9);
    expect(items.at(-1)).toHaveTextContent('Fact number 1.');
    expect(items.at(-1)).toHaveTextContent('10 Nov');
  });
});
