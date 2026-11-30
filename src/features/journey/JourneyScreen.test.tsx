import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ShellProvider } from '@/app/shellContext';
import { resetAll } from '@/data/repo';
import { seedDemo } from '@/data/seed';
import { profileRepo } from '@/data/repo';
import { JourneyScreen } from './JourneyScreen';
import { JourneyTile } from './JourneyTile';
import { todayKey } from '@/lib/dates';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ShellProvider>
        <Routes>
          <Route path="/journey/*" element={<JourneyScreen />} />
        </Routes>
      </ShellProvider>
    </MemoryRouter>,
  );
}

describe('Journey with the demo world', () => {
  beforeEach(async () => {
    await seedDemo();
  });

  it('Ahead: today, the running stage with its tinted stretch, and the seeded exam', async () => {
    renderAt('/journey');
    const stage = await screen.findByTestId('journey-stage', {}, { timeout: 4000 });
    expect(stage).toHaveTextContent('Invoicing module');
    expect(stage).toHaveTextContent('Stage 3 of 3: Send and track');
    expect(stage).toHaveTextContent('day 4 of 9, 5 days left');
    expect(screen.getByTestId('journey-today')).toHaveTextContent('Day 23');
    expect(screen.getByTestId('journey-late')).toHaveTextContent('1 late: Send two references to the cafe owner');
    expect(screen.getByText('Operating systems mid-sem')).toBeInTheDocument();
    // The stretch from today to the stage's end is in the Work colour; later stretches are plain.
    const pieces = [...screen.getByTestId('journey-ahead').querySelectorAll('[data-stretch]')].map((p) => p.getAttribute('data-stretch'));
    expect(pieces.slice(0, 3)).toEqual(['WORK', 'WORK', 'WORK']);
    expect(pieces.at(-1)).toBe('plain');
    expect(within(screen.getByTestId('journey-undated')).getAllByRole('link')).toHaveLength(5);
    expect(screen.getByTestId('journey-view-ahead')).toHaveAttribute('aria-current', 'page');
  });

  it('So far: the two closed stages and Day 1', async () => {
    renderAt('/journey/so-far');
    await screen.findByTestId('journey-begin', {}, { timeout: 4000 });
    expect(screen.getByText('Stage closed: PDF generation')).toBeInTheDocument();
    expect(screen.getByText('Stage closed: Data model and migrations')).toBeInTheDocument();
    expect(screen.getByTestId('journey-begin')).toHaveTextContent(/^Day 1, \w{3} \d+ \w{3}: the game began\.$/);
    expect(screen.getAllByTestId('journey-lesson')[0]).toHaveTextContent("schedule the block, don't decide in the moment");
    expect(screen.queryByTestId('journey-more')).toBeNull();
  });

  it('the tile shows the day, the level, the running stage and the next checkpoint', async () => {
    render(
      <MemoryRouter>
        <JourneyTile date={todayKey()} />
      </MemoryRouter>,
    );
    expect(await screen.findByTestId('journey-day', {}, { timeout: 4000 })).toHaveTextContent('Day 23');
    expect(screen.getByTestId('tile-journey')).toHaveTextContent(/Level \d+/);
    expect(screen.getByTestId('journey-tile-stage')).toHaveTextContent('Invoicing module: stage 3 of 3, 5 days left');
    expect(screen.getByTestId('journey-tile-next')).toHaveTextContent('Next: Call with the dental clinic, tomorrow');
  });
});

describe('Journey on a new game', () => {
  beforeEach(async () => {
    await resetAll();
    await profileRepo.ensure('Jai');
  });

  it('Ahead invites the first date; So far ends at Day 1; Show earlier is absent', async () => {
    renderAt('/journey');
    expect(await screen.findByTestId('journey-ahead-empty', {}, { timeout: 4000 })).toHaveTextContent('Nothing ahead yet.');
    fireEvent.click(screen.getByTestId('journey-view-sofar'));
    await waitFor(() => expect(screen.getByTestId('journey-begin')).toBeInTheDocument());
    expect(screen.getByTestId('journey-week')).toHaveTextContent('Nothing logged');
  });

  it('the tile invites a date when nothing is ahead', async () => {
    render(
      <MemoryRouter>
        <JourneyTile date={todayKey()} />
      </MemoryRouter>,
    );
    expect(await screen.findByTestId('journey-day', {}, { timeout: 4000 })).toHaveTextContent('Day 1');
    expect(screen.getByTestId('tile-journey')).toHaveTextContent('Nothing ahead yet.');
  });
});
