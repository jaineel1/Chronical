import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { HubStrip } from './HubStrip';

function strip(path: string, hosted = true) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <HubStrip pathname={path} hosted={hosted} />
    </MemoryRouter>,
  );
}

describe('HubStrip', () => {
  it('draws the place as a nav with its siblings and marks the current one, deep paths included', () => {
    strip('/trackers/abc');
    const nav = screen.getByRole('navigation', { name: 'Journey' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Path', 'Goals', 'Map', 'Trackers', 'You', 'Progress', 'Study', 'Cut', 'Work']);
    const current = within(nav).getByRole('link', { current: 'page' });
    expect(current).toHaveTextContent('Trackers');
    expect(current).toHaveAttribute('href', '/trackers');
    expect(links.filter((l) => l.getAttribute('aria-current'))).toHaveLength(1);
  });

  it('marks Cards on the review', () => {
    strip('/cards/review');
    expect(screen.getByRole('navigation', { name: 'Brain' })).toBeInTheDocument();
    expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent('Cards');
  });

  it('shows the Letter in the Day where Claude is on the page, and not where Home is the letter', () => {
    strip('/campfire');
    expect(screen.getAllByRole('link').map((l) => l.textContent)).toEqual(['Now', 'Coming up', 'Food', 'Feelings', 'Morning', 'Campfire', 'Brief', 'To-do', 'Week']);
    expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent('Campfire');
  });

  it('standalone: the Day row is Today, Coming up, Night', () => {
    strip('/now', false);
    expect(screen.getAllByRole('link').map((l) => l.textContent)).toEqual(['Now', 'Coming up', 'Food', 'Feelings', 'Campfire', 'Brief', 'To-do', 'Week']);
    expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent('Now');
  });

  it('draws nothing at Home, in More, or on a screen of no place', () => {
    for (const path of ['/', '/talk', '/more', '/vault/settings', '/edit/routines']) {
      const { container, unmount } = strip(path);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
    const { container } = strip('/morning', false);
    expect(container).toBeEmptyDOMElement();
  });
});
