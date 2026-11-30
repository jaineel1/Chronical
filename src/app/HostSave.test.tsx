import { render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { forgetHostSave } from '@/data/hostSave';
import { getHostSaveState, setHostSaveState } from '@/data/hostSaveState';
import { resetAll } from '@/data/repo';
import { HostSave, NO_ACCESS } from './HostSave';

const g = globalThis as { claude?: unknown };

function emptyDb() {
  const docs = new Map<string, Record<string, unknown>>();
  return {
    doc: (path: string) => ({
      get: async () => ({ exists: docs.has(path), data: () => docs.get(path) }),
      set: async (data: Record<string, unknown>) => void docs.set(path, data),
      delete: async () => void docs.delete(path),
    }),
  };
}

function hostWith(caps: Record<string, () => unknown>) {
  g.claude = {
    use: async (name: string) => {
      const c = caps[name];
      return c ? c() : null;
    },
  };
}

describe('HostSave first read', () => {
  beforeEach(async () => {
    await resetAll();
    localStorage.clear();
    forgetHostSave();
    setHostSaveState({ active: false, boot: 'loading', bootError: undefined, error: undefined, blocked: false });
  });

  afterEach(() => {
    delete g.claude;
  });

  it('fails, with "no access" words, when the host has no store for this page', async () => {
    hostWith({ user: () => ({ id: async () => 'u1' }) });
    render(<HostSave />);
    await waitFor(() => expect(getHostSaveState().boot).toBe('failed'));
    expect(getHostSaveState().bootError).toBe(NO_ACCESS);
  });

  it('fails, with "no access" words, when no player is signed in', async () => {
    hostWith({ db: emptyDb, user: () => ({ id: async () => null }) });
    render(<HostSave />);
    await waitFor(() => expect(getHostSaveState().boot).toBe('failed'));
    expect(getHostSaveState().bootError).toBe(NO_ACCESS);
  });

  it('fails, with "could not be read" words, when asking for the store throws', async () => {
    hostWith({
      db: () => {
        throw new Error('bridge down');
      },
      user: () => ({ id: async () => 'u1' }),
    });
    render(<HostSave />);
    await waitFor(() => expect(getHostSaveState().boot).toBe('failed'));
    expect(getHostSaveState().bootError).toMatch(/could not be read/);
    expect(getHostSaveState().bootError).toMatch(/bridge down/);
    expect(getHostSaveState().bootError).not.toBe(NO_ACCESS);
  });

  it('is ready once a store that holds nothing has been read', async () => {
    hostWith({ db: emptyDb, user: () => ({ id: async () => 'u1' }) });
    render(<HostSave />);
    await waitFor(() => expect(getHostSaveState().boot).toBe('ready'));
    expect(getHostSaveState().active).toBe(true);
  });

  it('is ready at once outside the claude.ai build', async () => {
    render(<HostSave />);
    await waitFor(() => expect(getHostSaveState().boot).toBe('ready'));
  });
});
