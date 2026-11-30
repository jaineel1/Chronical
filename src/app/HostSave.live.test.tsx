import { render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeHostStore, type FakeDevice } from '@/data/hostDbFake';
import { forgetHostDigest } from '@/data/hostDigest';
import { forgetHostSave } from '@/data/hostSave';
import { getHostSaveState, setHostSaveState } from '@/data/hostSaveState';
import { noteRepo, profileRepo, resetAll } from '@/data/repo';
import type { BackupFile } from '@/data/types';
import { HostSave } from './HostSave';

const rounds = vi.hoisted(() => ({ n: 0 }));
vi.mock('@/data/hostSave', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/data/hostSave')>();
  return {
    ...real,
    hostSaveOnce: (s: Parameters<typeof real.hostSaveOnce>[0]) => {
      rounds.n++;
      return real.hostSaveOnce(s);
    },
  };
});

const g = globalThis as { claude?: unknown };
const MANIFEST = 'data/users/u1/save';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function host(device: FakeDevice) {
  g.claude = {
    use: async (name: string) => {
      if (name === 'db') return device.db;
      if (name === 'user') return { id: async () => 'u1' };
      return null;
    },
  };
}

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
}

/** Another device saves, built on the store's current save, with one more note. */
async function phoneSaves(store: FakeHostStore, text: string): Promise<string> {
  const m = store.docs.get(MANIFEST) as { gen: string; parts: number; lineage?: string };
  let body = '';
  for (let i = 0; i < m.parts; i++) body += store.docs.get(`data/users/u1/save-${m.gen}-${i}`)?.text as string;
  const file = JSON.parse(body) as BackupFile;
  const at = new Date().toISOString();
  (file.tables.notes as unknown[]).push({ id: `phone-${text}`, createdAt: at, updatedAt: at, date: '2026-11-25', kind: 'life', text, at });
  const gen = `phone${Math.random().toString(36).slice(2, 8)}`;
  store.docs.set(`data/users/u1/save-${gen}-0`, { text: JSON.stringify(file) });
  await store.write(MANIFEST, { ...m, gen, parts: 1, lineage: [m.gen, ...(m.lineage ? m.lineage.split(' ') : [])].join(' ') });
  return gen;
}

async function hasNote(text: string): Promise<boolean> {
  return (await noteRepo.forDate('2026-11-25')).some((n) => n.text === text);
}

describe('HostSave live sync', () => {
  let store: FakeHostStore;

  beforeEach(async () => {
    await resetAll();
    localStorage.clear();
    forgetHostSave();
    forgetHostDigest();
    setHostSaveState({ active: false, boot: 'loading', bootError: undefined, error: undefined, blocked: false });
    setVisibility('visible');
    store = new FakeHostStore();
    await profileRepo.ensure('Jai');
    rounds.n = 0;
  });

  afterEach(() => {
    delete g.claude;
  });

  /** Mounted, first round done and the store written, the first snapshot delivered. */
  async function mounted(device: FakeDevice, peekMs?: number) {
    host(device);
    const view = render(<HostSave peekMs={peekMs} />);
    await waitFor(() => expect(getHostSaveState().boot).toBe('ready'));
    await waitFor(() => expect(store.docs.has(MANIFEST)).toBe(true));
    await sleep(50);
    return view;
  }

  it('a snapshot of a foreign generation starts exactly one round, which pulls and writes nothing', async () => {
    const view = await mounted(store.device());
    expect(rounds.n).toBe(1);
    const sets = store.counts.set;
    await phoneSaves(store, 'from the phone');
    await waitFor(async () => expect(await hasNote('from the phone')).toBe(true));
    await sleep(50);
    expect(rounds.n).toBe(2);
    expect(store.counts.set).toBe(sets);
    // The same generation again (a refresh of the listener) is already merged: no round.
    await store.notify(MANIFEST);
    await sleep(50);
    expect(rounds.n).toBe(2);
    // The rows the pull brought in settle into one more local round, which finds nothing to write.
    await sleep(4500);
    expect(store.counts.set).toBe(sets);
    view.unmount();
  }, 12_000);

  it("this page's own writes start no round, even with a pending echo first", async () => {
    const view = await mounted(store.device({ pendingEcho: true }));
    expect(rounds.n).toBe(1);
    await store.notify(MANIFEST);
    await sleep(50);
    expect(rounds.n).toBe(1);
    view.unmount();
  });

  it('a change here is written after it settles, and the snapshot of that write starts nothing', async () => {
    const view = await mounted(store.device({ pendingEcho: true }));
    const gen = (store.docs.get(MANIFEST) as { gen: string }).gen;
    await noteRepo.add('2026-11-25', 'life', 'from the laptop');
    await waitFor(() => expect((store.docs.get(MANIFEST) as { gen: string }).gen).not.toBe(gen), { timeout: 8000 });
    await sleep(100);
    expect(rounds.n).toBe(2);
    view.unmount();
  }, 12_000);

  it('coming back into view and coming back online in one tick make one round', async () => {
    const view = await mounted(store.device());
    expect(rounds.n).toBe(1);
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
    await sleep(100);
    expect(rounds.n).toBe(2);
    view.unmount();
  });

  it('a trigger while a round runs makes another only when the store still holds news', async () => {
    const view = await mounted(store.device());
    // News arrives together with a visibility trigger: the first round takes the news, no second is needed.
    const pulled = phoneSaves(store, 'one');
    window.dispatchEvent(new Event('online'));
    await pulled;
    await waitFor(async () => expect(await hasNote('one')).toBe(true));
    await sleep(100);
    expect(rounds.n).toBe(2);
    view.unmount();
  });

  it('a listener that dies falls back to reading the manifest while visible, and pulls news', async () => {
    const view = await mounted(store.device(), 40);
    // The manifest and the inbox.
    expect(store.listenerCount()).toBe(2);
    store.kill();
    await sleep(150);
    // Peeks found nothing new: no round, nothing written.
    expect(rounds.n).toBe(1);
    const sets = store.counts.set;
    await phoneSaves(store, 'while deaf');
    await waitFor(async () => expect(await hasNote('while deaf')).toBe(true));
    expect(rounds.n).toBe(2);
    expect(store.counts.set).toBe(sets);
    // Hidden: no reads at all.
    setVisibility('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    await sleep(60);
    const gets = store.counts.get;
    await sleep(150);
    expect(store.counts.get).toBe(gets);
    view.unmount();
  });

  it('a runtime with no onSnapshot peeks instead', async () => {
    const view = await mounted(store.device({ legacy: true }), 40);
    expect(store.listenerCount()).toBe(0);
    await phoneSaves(store, 'old runtime');
    await waitFor(async () => expect(await hasNote('old runtime')).toBe(true));
    view.unmount();
  });

  it('subscribes once, and lets go on unmount', async () => {
    const view = await mounted(store.device());
    document.dispatchEvent(new Event('visibilitychange'));
    await sleep(100);
    // The manifest and the inbox, once each.
    expect(store.counts.subscribe).toBe(2);
    view.unmount();
    expect(store.listenerCount()).toBe(0);
  });
});
