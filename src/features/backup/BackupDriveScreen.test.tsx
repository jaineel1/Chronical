import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ShellProvider } from '@/app/shellContext';
import { profileRepo, resetAll } from '@/data/repo';
import { BackupDriveScreen } from './BackupDriveScreen';
import { FakeDrive } from './fakeDrive';
import { setDriveFailure } from './status';

const g = globalThis as { claude?: unknown };

function host(mcp: unknown) {
  g.claude = { use: async (name: string) => (name === 'mcp' ? mcp : null) };
}

function renderScreen() {
  return render(
    <MemoryRouter initialEntries={['/backup-drive']}>
      <ShellProvider>
        <Routes>
          <Route path="/backup-drive" element={<BackupDriveScreen />} />
          <Route path="/more" element={<p data-testid="more-page">More</p>} />
          <Route path="/vault/data" element={<p data-testid="data-page">Backups</p>} />
        </Routes>
      </ShellProvider>
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  await resetAll();
  setDriveFailure(null);
  await profileRepo.ensure('Test');
});

afterEach(() => {
  delete g.claude;
});

describe('the Drive backup screen', () => {
  it('sends him to More outside the claude.ai build', async () => {
    renderScreen();
    expect(await screen.findByTestId('more-page')).toBeInTheDocument();
  });

  it('without connectors says so and offers the existing backup', async () => {
    host(null);
    renderScreen();
    expect(await screen.findByTestId('drive-no-mcp')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Save a backup another way' }));
    expect(await screen.findByTestId('data-page')).toBeInTheDocument();
  });

  it('copies on his click and says when and how big', async () => {
    const drive = new FakeDrive();
    host(drive);
    renderScreen();
    expect(await screen.findByText('Never copied to Google Drive.')).toBeInTheDocument();
    expect(drive.calls).toHaveLength(0);
    const button = screen.getByTestId('drive-copy');
    await waitFor(() => expect(button).not.toBeDisabled());
    fireEvent.click(button);
    expect(await screen.findByTestId('drive-done')).toHaveTextContent(/Copied chronicle-backup-\d{4}-\d\d-\d\d\.json to your Google Drive/);
    await waitFor(() => expect(screen.getByTestId('drive-state')).toHaveTextContent(/^Last copied on \w{3} \d{1,2} \w{3}, \d+ KB\.$/));
    expect(drive.files).toHaveLength(1);
  });

  it('a refused consent shows the failure and its way back', async () => {
    const drive = new FakeDrive();
    drive.failNext.push({ code: 'consent_required' });
    host(drive);
    renderScreen();
    const button = await screen.findByTestId('drive-copy');
    await waitFor(() => expect(button).not.toBeDisabled());
    fireEvent.click(button);
    const problem = await screen.findByTestId('drive-problem');
    expect(problem).toHaveTextContent(/^Failed on \w{3} \d{1,2} \w{3}: Google Drive was not allowed/);
    expect(screen.getByTestId('drive-state')).toHaveTextContent('Never copied to Google Drive.');
    expect(drive.calls).toHaveLength(1);
  });

  it('a tool error says nothing was made', async () => {
    const drive = new FakeDrive();
    drive.failNext.push({ code: 'tool_error' });
    host(drive);
    renderScreen();
    const button = await screen.findByTestId('drive-copy');
    await waitFor(() => expect(button).not.toBeDisabled());
    fireEvent.click(button);
    expect(await screen.findByTestId('drive-problem')).toHaveTextContent('Google Drive refused the file. Nothing was made.');
  });

  it('the switch keeps the reminder setting', async () => {
    host(new FakeDrive());
    renderScreen();
    const sw = await screen.findByTestId('drive-remind');
    fireEvent.click(sw);
    await waitFor(async () => expect((await profileRepo.get())!.settings.driveBackup?.remind).toBe(true));
    expect(await screen.findByText('No backup in Google Drive yet')).toBeInTheDocument();
  });
});
