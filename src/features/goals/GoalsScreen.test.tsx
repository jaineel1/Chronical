import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ShellProvider } from '@/app/shellContext';
import { db } from '@/data/db';
import { goalNoteRepo } from '@/data/goalNoteRepo';
import { profileRepo, resetAll, stamp } from '@/data/repo';
import type { Goal, Milestone } from '@/data/types';
import { VoiceSessionContext, type VoiceSession } from '@/features/console/sessionContext';
import { GoalsScreen } from './GoalsScreen';
import { GoalsTile, nextLine } from './GoalsTile';
import { talkLine } from './GoalDetail';

const TODAY = '2026-11-25';
let marathon: Goal;

function renderAt(path: string, session: Partial<VoiceSession> | null = null) {
  return render(
    <VoiceSessionContext.Provider value={session as VoiceSession | null}>
      <MemoryRouter initialEntries={[path]}>
        <ShellProvider>
          <GoalsScreen />
        </ShellProvider>
      </MemoryRouter>
    </VoiceSessionContext.Provider>,
  );
}

const add = (kind: 'do' | 'dont' | 'advice', text: string, from: 'you' | 'claude' = 'you') => goalNoteRepo.add({ goalId: marathon.id, kind, text, from, date: TODAY });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00`));
  await resetAll();
  await profileRepo.ensure('Jai');
  marathon = { ...stamp<Goal>({ pillar: 'BODY', title: 'Sub-4 marathon', why: 'Hold a hard thing for 22 weeks.', status: 'active', targetDate: '2026-12-25' }), createdAt: '2026-11-01T00:00:00.000Z' };
  await db.goals.put(marathon);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the goals list', () => {
  it('shows active goals with their date, progress and open recommendations, and folds the rest', async () => {
    await db.milestones.put(stamp<Milestone>({ goalId: marathon.id, title: 'Base', from: '2026-11-01', dueDate: '2026-11-20', doneAt: '2026-11-20T10:00:00.000Z' }));
    await db.milestones.put(stamp<Milestone>({ goalId: marathon.id, title: 'Build', from: '2026-11-21', dueDate: '2026-12-10' }));
    await db.milestones.put(stamp<Milestone>({ goalId: marathon.id, title: 'Taper', from: '2026-12-11', dueDate: '2026-12-25' }));
    await add('advice', 'Tempo on Wednesday', 'claude');
    await db.goals.put(stamp<Goal>({ pillar: 'MIND', title: 'Learn piano', why: '', status: 'paused' }));
    renderAt('/');
    const card = await screen.findByTestId('goal-card');
    expect(card).toHaveTextContent('Sub-4 marathon');
    expect(card).toHaveTextContent('in 30 days');
    expect(card).toHaveTextContent('Stage 2 of 3');
    expect(card).toHaveTextContent('1 recommendation open');
    expect(screen.getAllByTestId('goal-card')).toHaveLength(1);
    expect(screen.getByTestId('goals-folded')).toHaveTextContent('Learn piano');
    expect(card).toHaveAttribute('href', `/goals/${marathon.id}`);
  });

  it('invites with no goal, and shows a talk button only where Claude is', async () => {
    await db.goals.clear();
    const ask = vi.fn();
    renderAt('/', { online: true, ask });
    expect(await screen.findByTestId('goals-empty')).toHaveTextContent('Tell Claude what you want');
    fireEvent.click(screen.getByTestId('goals-talk'));
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('has no talk button without Claude on the page', async () => {
    await db.goals.clear();
    renderAt('/');
    await screen.findByTestId('goals-empty');
    expect(screen.queryByTestId('goals-talk')).toBeNull();
  });
});

describe('one goal', () => {
  it('shows title, why, date, and Do and Do not with who said each', async () => {
    await add('do', 'Long run on Sunday');
    await add('dont', 'No new shoes', 'claude');
    renderAt(`/${marathon.id}`);
    const head = await screen.findByTestId('goal-head');
    expect(head).toHaveTextContent('Sub-4 marathon');
    expect(head).toHaveTextContent('Hold a hard thing for 22 weeks.');
    expect(head).toHaveTextContent('in 30 days');
    expect(await screen.findByTestId('lines-do')).toHaveTextContent('Long run on SundayYou');
    expect(screen.getByTestId('lines-dont')).toHaveTextContent('No new shoesClaude');
    expect(screen.getByTestId('goal-edit')).toHaveAttribute('href', `/edit/goals/${marathon.id}`);
  });

  it('retires a line with one tap, and undoes it', async () => {
    await add('do', 'Long run on Sunday');
    renderAt(`/${marathon.id}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Retire: Long run on Sunday' }));
    await waitFor(() => expect(screen.queryByTestId('goal-line')).toBeNull());
    const [row] = await goalNoteRepo.list(marathon.id);
    expect(row).toMatchObject({ outcome: 'dropped' });
    expect(await screen.findByTestId('goal-undo')).toHaveTextContent('Retired: Long run on Sunday');
    fireEvent.click(screen.getByTestId('goal-undo-button'));
    expect(await screen.findByTestId('goal-line')).toHaveTextContent('Long run on Sunday');
    expect((await goalNoteRepo.list(marathon.id))[0]!.closedAt).toBeUndefined();
    expect(screen.queryByTestId('goal-undo')).toBeNull();
  });

  it('Done and Not for me move a recommendation to earlier with its outcome', async () => {
    await add('advice', 'Tempo on Wednesday', 'claude');
    await add('advice', 'Buy a watch', 'claude');
    renderAt(`/${marathon.id}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Done: Tempo on Wednesday' }));
    await waitFor(() => expect(screen.getAllByTestId('goal-advice')).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Not for me: Buy a watch' }));
    await waitFor(() => expect(screen.queryAllByTestId('goal-advice')).toHaveLength(0));
    const earlier = await screen.findByTestId('advice-earlier');
    const rows = within(earlier).getAllByTestId('goal-advice-earlier').map((r) => r.textContent);
    expect(rows.some((t) => t!.includes('Tempo on Wednesday') && t!.includes('Done'))).toBe(true);
    expect(rows.some((t) => t!.includes('Buy a watch') && t!.includes('Not for me'))).toBe(true);
    const done = (await goalNoteRepo.list(marathon.id)).find((n) => n.text === 'Tempo on Wednesday')!;
    expect(done.outcome).toBe('done');
  });

  it('adds a typed line to Do and Do not, on Enter, as his own', async () => {
    renderAt(`/${marathon.id}`);
    const field = await screen.findByTestId('add-do');
    fireEvent.change(field, { target: { value: 'Sleep by 23:00' } });
    fireEvent.submit(field.closest('form')!);
    await waitFor(async () => expect((await goalNoteRepo.open(marathon.id)).map((n) => `${n.kind}/${n.from}/${n.text}`)).toEqual(['do/you/Sleep by 23:00']));
    expect((screen.getByTestId('add-do') as HTMLInputElement).value).toBe('');
    fireEvent.change(screen.getByTestId('add-dont'), { target: { value: '  ' } });
    fireEvent.submit(screen.getByTestId('add-dont').closest('form')!);
    fireEvent.change(screen.getByTestId('add-dont'), { target: { value: 'Late nights' } });
    fireEvent.submit(screen.getByTestId('add-dont').closest('form')!);
    await waitFor(async () => expect((await goalNoteRepo.open(marathon.id)).map((n) => n.kind).sort()).toEqual(['do', 'dont']));
  });

  it('shows stages as a path and milestones with bars', async () => {
    await db.milestones.put(stamp<Milestone>({ goalId: marathon.id, title: 'Build', from: '2026-11-21', dueDate: '2026-12-10', focus: 'Long run to 28 km' }));
    await db.milestones.put(stamp<Milestone>({ goalId: marathon.id, title: 'Half under 1:55', target: 115, current: 100, unit: 'min' }));
    renderAt(`/${marathon.id}`);
    const stage = await screen.findByTestId('goal-stage');
    expect(stage).toHaveTextContent('Build');
    expect(stage).toHaveTextContent('running, day 5 of 20');
    expect(stage).toHaveTextContent('Long run to 28 km');
    expect(screen.getByTestId('goal-milestone')).toHaveTextContent('100 of 115 min');
    expect(screen.getByRole('meter', { name: /Half under 1:55/ })).toBeInTheDocument();
  });

  it('links the tracker and the page', async () => {
    const { trackerRepo } = await import('@/data/trackerRepo');
    const { pageRepo } = await import('@/data/pageRepo');
    const { tracker } = await trackerRepo.ensure({ name: 'Weekly km', unit: 'km' });
    await trackerRepo.addEntry(tracker.id, { date: '2026-11-24', value: 42 });
    const { page } = await pageRepo.save({ title: 'Marathon method', body: 'x', by: 'you' });
    await db.goals.put({ ...marathon, tracker: 'Weekly km', page: 'Marathon method' });
    renderAt(`/${marathon.id}`);
    const t = await screen.findByTestId('goal-tracker');
    expect(t).toHaveTextContent('Weekly km');
    expect(t).toHaveTextContent('42 km, yesterday');
    expect(t).toHaveAttribute('href', `/trackers/${tracker.id}`);
    expect(await screen.findByTestId('goal-page')).toHaveAttribute('href', `/notebook/${page.id}`);
  });

  it('shows Talk about this goal only where Claude is, and sends the line', async () => {
    const ask = vi.fn();
    const first = renderAt(`/${marathon.id}`);
    await screen.findByTestId('goal-head');
    expect(screen.queryByTestId('goal-talk')).toBeNull();
    first.unmount();
    renderAt(`/${marathon.id}`, { online: true, ask });
    fireEvent.click(await screen.findByTestId('goal-talk'));
    expect(ask).toHaveBeenCalledWith(talkLine('Sub-4 marathon'));
    expect(talkLine('Sub-4 marathon')).toBe('Let\'s talk about my goal "Sub-4 marathon". What should I do, what should I stop, and what do you recommend next?');
  });

  it('says so for a goal that is gone', async () => {
    renderAt('/nope');
    expect(await screen.findByTestId('goal-missing')).toBeInTheDocument();
  });
});

describe('the goals tile', () => {
  const renderTile = () =>
    render(
      <MemoryRouter>
        <GoalsTile date={TODAY} />
      </MemoryRouter>,
    );

  it('renders nothing with no active goal', async () => {
    await db.goals.clear();
    const { container } = renderTile();
    await new Promise((r) => setTimeout(r, 50));
    expect(container).toBeEmptyDOMElement();
  });

  it('shows up to three active goals with the next recommendation, the stage end or the date', async () => {
    await add('advice', 'Tempo on Wednesday', 'claude');
    const g2 = stamp<Goal>({ pillar: 'WORK', title: 'Invoicing module', why: '', status: 'active' });
    const g3 = stamp<Goal>({ pillar: 'MIND', title: 'Read a book', why: '', status: 'active', targetDate: '2026-12-05' });
    const g4 = stamp<Goal>({ pillar: 'SKIN', title: 'Skin routine', why: '', status: 'active' });
    await db.goals.bulkPut([g2, g3, g4]);
    await db.milestones.put(stamp<Milestone>({ goalId: g2.id, title: 'Send one invoice', from: '2026-11-20', dueDate: '2026-11-28' }));
    renderTile();
    await waitFor(() => expect(screen.getAllByTestId('tile-goal')).toHaveLength(3));
    const text = (name: string) => screen.getAllByTestId('tile-goal').find((r) => r.textContent!.includes(name))!.textContent;
    expect(text('Sub-4 marathon')).toContain('Tempo on Wednesday');
    expect(text('Invoicing module')).toContain('Send one invoice, ends in 3 days');
    expect(text('Read a book')).toContain('Target in 10 days');
    expect(screen.getByTestId('tile-goals-open')).toHaveAttribute('href', '/goals');
    expect(screen.getByTestId('tile-goals')).toHaveTextContent('4 active');
  });

  it('nextLine falls back to the pillar', () => {
    expect(nextLine({ goal: { ...marathon, targetDate: undefined }, milestones: [], notes: [] }, TODAY)).toBe('Body');
  });
});
