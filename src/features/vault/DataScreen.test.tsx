import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShellProvider } from '@/app/shellContext';
import { profileRepo, resetAll } from '@/data/repo';
import { DataScreen } from './DataScreen';

const g = globalThis as { claude?: unknown };

/** The profile arrives through a live query a moment after the first render. */
async function profileLoaded() {
  await new Promise((r) => setTimeout(r, 100));
}

function renderData() {
  return render(
    <ShellProvider>
      <MemoryRouter>
        <DataScreen />
      </MemoryRouter>
    </ShellProvider>,
  );
}

describe('Data screen in the claude.ai build (downloads are blocked there)', () => {
  let writes: string[];
  let refuse: boolean;
  let clickSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    await resetAll();
    await profileRepo.ensure('Jai');
    await profileRepo.update({ stateOfMeMd: '# State of Me\n\nsteady' });
    g.claude = { use: async () => null };
    writes = [];
    refuse = false;
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (t: string) => {
          if (refuse) throw new Error('denied');
          writes.push(t);
        },
      },
    });
    // jsdom has no execCommand: the fallback copy fails, as a sandbox that refuses the clipboard would.
    (document as unknown as { execCommand: () => boolean }).execCommand = () => false;
    clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click');
  });

  afterEach(() => {
    delete g.claude;
    clickSpy.mockRestore();
  });

  it('copies the backup instead of downloading it, and says so', async () => {
    renderData();
    expect(screen.queryByTestId('export-backup')).toBeNull();
    const buttons = screen.getAllByTestId('copy-backup');
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]!);
    await screen.findByText('Copied. The backup is on the clipboard. The API key is not in it.');
    expect(writes).toHaveLength(1);
    expect(JSON.parse(writes[0]!)).toMatchObject({ app: 'chronicle' });
    expect(clickSpy).not.toHaveBeenCalled();
  });

  it('shows the text to copy by hand when the clipboard is refused', async () => {
    refuse = true;
    renderData();
    await profileLoaded();
    fireEvent.click(screen.getByTestId('export-state-of-me'));
    const out = await screen.findByTestId('export-text-out');
    expect((out as HTMLTextAreaElement).value).toContain('steady');
    expect(screen.getByText(/refused the clipboard/)).toBeInTheDocument();
    expect(clickSpy).not.toHaveBeenCalled();
  });

  it('copies State of Me with its own words, and the reset says to copy a backup first', async () => {
    renderData();
    expect(screen.getByText(/Copy a backup first/)).toBeInTheDocument();
    expect(screen.queryByText(/Export a backup first/)).toBeNull();
    await profileLoaded();
    fireEvent.click(screen.getByTestId('export-state-of-me'));
    await waitFor(() => expect(writes[0]).toContain('steady'));
    expect(screen.getByText(/Copied\. Your State of Me and Origin Sheet is on the clipboard/)).toBeInTheDocument();
  });
});

describe('Data screen in the plain build', () => {
  beforeEach(async () => {
    await resetAll();
    await profileRepo.ensure('Jai');
  });

  it('keeps the downloads and their words', () => {
    renderData();
    expect(screen.getByTestId('export-backup')).toHaveTextContent('Export backup');
    expect(screen.getByTestId('copy-backup')).toHaveTextContent('Copy backup');
    expect(screen.getByTestId('export-dataset')).toHaveTextContent('Export dataset');
    expect(screen.getByText(/Export a backup first/)).toBeInTheDocument();
  });
});
