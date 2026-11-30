import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ShellProvider } from '@/app/shellContext';
import { dayLogRepo, profileRepo, resetAll } from '@/data/repo';
import { addDays, nowIso, todayKey } from '@/lib/dates';
import { MorningScreen } from './MorningScreen';
import { firstSentences, lessonLine, lowerFirst, sentences, toParagraphs, wordCount } from './letterText';

function renderMorning() {
  return render(
    <ShellProvider>
      <MemoryRouter initialEntries={['/']}>
        <MorningScreen />
      </MemoryRouter>
    </ShellProvider>,
  );
}

describe('MorningScreen', () => {
  beforeEach(async () => {
    await resetAll();
    await profileRepo.ensure('Asha');
    const start = new Date();
    start.setDate(start.getDate() - 9);
    await profileRepo.update({ onboardedAt: nowIso(), startedAt: start.toISOString() });
  });

  it('invites the first Campfire before any letter', async () => {
    renderMorning();
    expect(await screen.findByText("No letter yet. Tonight's Campfire writes the first one.")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: "Open tonight's log" })).toHaveAttribute('href', '/campfire');
    expect(screen.queryByText("Today's quests")).not.toBeInTheDocument();
  });

  it('says which night an older letter came from, omits empty quests, and marks a generic affirmation by title only', async () => {
    const date = addDays(todayKey(), -3);
    await dayLogRepo.update(date, {
      briefMd: 'Day 7. You slept 8 hours.\n\nKeep going.',
      affirmations: ['You are enough.'],
      warnings: ['Sleep slipped twice.'],
      insights: ['Runs follow early nights.'],
      lessonMd: 'From Atomic Habits: never miss twice.',
    });
    renderMorning();
    expect(await screen.findByText('From Night 7')).toBeInTheDocument();
    expect(screen.getByText('since Night 7')).toBeInTheDocument();
    expect(screen.getByTestId('letter')).toHaveTextContent('ay 7. You slept 8 hours.');
    expect(screen.queryByText("Today's quests")).not.toBeInTheDocument();
    expect(screen.getByText('You are enough.')).toHaveAttribute('title', 'No number or name from your log');
    expect(screen.queryByText('(generic)')).not.toBeInTheDocument();
    expect(screen.getByText('Sleep slipped twice.')).not.toHaveClass('text-bad');
    expect(screen.getByTestId('warnings')).toHaveTextContent('Watch out');
    expect(screen.getByTestId('patterns')).toHaveTextContent('Runs follow early nights.');
    expect(screen.getByTestId('lesson')).toHaveTextContent('From Atomic Habits: never miss twice.');
    expect(screen.getByRole('link', { name: 'Routines' })).toHaveAttribute('href', '/edit/routines');
  });
});

describe('MorningScreen with a week review', () => {
  beforeEach(async () => {
    await resetAll();
    await profileRepo.ensure('Asha');
    await profileRepo.update({ onboardedAt: nowIso() });
  });

  it('shows the week quests apart from the day quests', async () => {
    await dayLogRepo.update(addDays(todayKey(), -1), {
      briefMd: 'Day 2. A short letter.',
      quests: [
        { id: 'q1', pillar: 'BODY', text: 'Walk after lunch', reward: 'legs', done: false },
        { id: 'wk-1', pillar: 'MIND', text: 'Call home twice', reward: 'they hear from you', done: true },
      ],
    });
    renderMorning();
    expect(await screen.findByText("Today's quests")).toBeInTheDocument();
    expect(screen.getByText('Quests for the week')).toBeInTheDocument();
    expect(screen.getByTestId('quests')).toHaveTextContent('Walk after lunch');
    expect(screen.getByTestId('quests')).not.toHaveTextContent('Call home twice');
    expect(screen.getByText('0 of 1 open')).toBeInTheDocument();
  });

  it('shows promises in their own group, ticks them on their day, and keeps them out of the letter count', async () => {
    const today = todayKey();
    const yesterday = addDays(today, -1);
    await dayLogRepo.update(yesterday, {
      briefMd: 'Day 2. A short letter.',
      quests: [
        { id: 'q1', text: 'Walk after lunch', done: false },
        { id: 'q2', text: 'Read ten pages', done: true },
        { id: 'p1', text: 'Send the proposal', done: false, by: 'talk' },
        { id: 'p0', text: 'Kept already', done: true, by: 'talk' },
      ],
    });
    await dayLogRepo.update(today, { quests: [{ id: 'p2', text: 'Call the bank', done: false, by: 'talk' }] });
    renderMorning();
    expect(await screen.findByText('Promised')).toBeInTheDocument();
    // The letter: 1 of its 2 quests open. Promised: both shown promises open (the kept earlier one is left out).
    expect(screen.getByText('1 of 2 open')).toBeInTheDocument();
    expect(screen.getByText('2 of 2 open')).toBeInTheDocument();
    expect(screen.getByTestId('quests')).not.toHaveTextContent('Send the proposal');
    const promises = screen.getByTestId('promises');
    expect(promises).toHaveTextContent('Send the proposal');
    expect(promises).toHaveTextContent('Call the bank');
    expect(promises).not.toHaveTextContent('Kept already');
    expect(promises).toHaveTextContent('Due ');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Call the bank' }));
    await waitFor(async () => expect((await dayLogRepo.get(today))?.quests[0]?.done).toBe(true));
    expect((await dayLogRepo.get(today))?.quests[0]?.by).toBe('talk');
  });

  it('shows no promise group without promises', async () => {
    await dayLogRepo.update(addDays(todayKey(), -1), { briefMd: 'Day 2.', quests: [{ id: 'q1', text: 'Walk after lunch', done: false }] });
    renderMorning();
    expect(await screen.findByText("Today's quests")).toBeInTheDocument();
    expect(screen.queryByText('Promised')).not.toBeInTheDocument();
  });
});

describe('letter text', () => {
  it('splits paragraphs and sentences without breaking numbers', () => {
    expect(toParagraphs('# Hi\nline one\nline two\n\n- a list line\n\n---')).toEqual(['Hi line one line two', 'a list line']);
    expect(sentences('Day 23. You ran 8.5 km at 5:52. Then rest.')).toEqual(['Day 23.', 'You ran 8.5 km at 5:52.', 'Then rest.']);
    expect(firstSentences('One. Two. Three.')).toEqual({ text: 'One. Two.', more: true });
    expect(firstSentences('One. Two.')).toEqual({ text: 'One. Two.', more: false });
    expect(firstSentences('One. Two.\n\nThree.')).toEqual({ text: 'One. Two.', more: true });
    expect(wordCount('Day 23. You ran 8 km — at 5:52.')).toBe(8);
  });

  it('formats insights and lessons', () => {
    expect(lowerFirst('Late nights hurt.')).toBe('late nights hurt.');
    expect(lowerFirst('Mentor went quiet.', ['Mentor'])).toBe('Mentor went quiet.');
    expect(lowerFirst('I slept.')).toBe('I slept.');
    expect(lessonLine("From Deep Work: schedule the block, don't decide in the moment.")).toBe(
      "Lesson for today, from Deep Work: schedule the block, don't decide in the moment.",
    );
    expect(lessonLine('Rest is training.')).toBe('Lesson for today: Rest is training.');
  });
});
