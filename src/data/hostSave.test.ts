import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HostDb } from '@/lib/claude/host';
import {
  HostSaveBlocked,
  PART_CHARS,
  forgetHostSave,
  hostPauseRounds,
  hostPushNext,
  hostReplaceLocal,
  hostSaveOnce,
  hostUseStoreGame,
  split,
  type HostStore,
} from './hostSave';
import { dayLogRepo, exportBackup, importBackup, noteRepo, profileRepo, resetAll } from './repo';
import type { BackupFile } from './types';

/** The artifact store, as a map of documents. With `utf8`, text goes through UTF-8 as a real store would keep it. */
function fakeDb(opts: { utf8?: boolean; afterSet?: (path: string) => Promise<void> | void } = {}): { db: HostDb; docs: Map<string, Record<string, unknown>> } {
  const docs = new Map<string, Record<string, unknown>>();
  const db: HostDb = {
    doc: (path) => ({
      get: async () => ({ exists: docs.has(path), data: () => docs.get(path) }),
      set: async (data) => {
        const copy = structuredClone(data);
        if (opts.utf8 && typeof copy.text === 'string') copy.text = new TextDecoder().decode(new TextEncoder().encode(copy.text));
        docs.set(path, copy);
        await opts.afterSet?.(path);
      },
      delete: async () => void docs.delete(path),
    }),
  };
  return { db, docs };
}

async function startGame(): Promise<void> {
  await profileRepo.ensure('Jai');
}

describe('hostSaveOnce', () => {
  let store: HostStore;
  let docs: Map<string, Record<string, unknown>>;

  beforeEach(async () => {
    await resetAll();
    localStorage.clear();
    forgetHostSave();
    const fake = fakeDb();
    docs = fake.docs;
    store = { db: fake.db, userId: 'u1' };
  });

  it('writes nothing while there is no game on either side', async () => {
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: false });
    expect(docs.size).toBe(0);
  });

  it('saves the game under the private path, in parts, and gives it back to an empty browser', async () => {
    await startGame();
    await noteRepo.add('2026-11-25', 'rant', 'x'.repeat(PART_CHARS * 2));
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: true });
    expect([...docs.keys()].every((k) => k.startsWith('data/users/u1/'))).toBe(true);
    expect(docs.get('data/users/u1/save')?.parts).toBeGreaterThanOrEqual(3);
    const before = await exportBackup();

    await resetAll();
    localStorage.clear();
    forgetHostSave();
    const report = await hostSaveOnce(store);
    expect(report.pushed).toBe(false);
    expect(report.received).toBeGreaterThan(0);
    expect((await exportBackup()).tables).toEqual(before.tables);
  });

  it('pushes a change, drops the old parts, and does not rewrite an unchanged save', async () => {
    await startGame();
    await hostSaveOnce(store);
    const first = docs.get('data/users/u1/save')?.gen;
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: false });
    expect(docs.get('data/users/u1/save')?.gen).toBe(first);

    await new Promise((r) => setTimeout(r, 5));
    await dayLogRepo.ensure('2026-11-25');
    await dayLogRepo.update('2026-11-25', { feltLine: 'steady' });
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: true });
    const gen = docs.get('data/users/u1/save')?.gen as string;
    expect(gen).not.toBe(first);
    expect([...docs.keys()].filter((k) => k.includes('/save-')).every((k) => k.includes(gen))).toBe(true);
  });

  it('merges a second browser instead of overwriting it', async () => {
    await startGame();
    await noteRepo.add('2026-11-24', 'life', 'from the laptop');
    await hostSaveOnce(store);

    // A browser that already has its own lines and has never seen the store.
    localStorage.clear();
    forgetHostSave();
    await noteRepo.add('2026-11-25', 'life', 'from the phone');
    await hostSaveOnce(store);
    const texts = (await noteRepo.forDate('2026-11-24')).concat(await noteRepo.forDate('2026-11-25')).map((n) => n.text);
    expect(texts).toEqual(['from the laptop', 'from the phone']);
  });

  it('lets a real game in the store replace a demo or a half-done onboarding in a new browser', async () => {
    await startGame();
    await profileRepo.update({ onboardedAt: '2026-11-01T00:00:00.000Z', stateOfMeMd: 'the real one' });
    await hostSaveOnce(store);

    await resetAll();
    localStorage.clear();
    forgetHostSave();
    await profileRepo.ensure('Someone trying the demo');
    await profileRepo.updateSettings({ demo: true });
    await profileRepo.update({ onboardedAt: '2026-11-25T00:00:00.000Z' });
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: false });
    expect((await profileRepo.get())?.stateOfMeMd).toBe('the real one');
  });

  it('never stores the API key', async () => {
    await startGame();
    await profileRepo.updateSettings({ apiKey: 'sk-secret' });
    await hostSaveOnce(store);
    expect(JSON.stringify([...docs.values()])).not.toContain('sk-secret');
    expect((await profileRepo.get())?.settings.apiKey).toBe('sk-secret');
  });
});

/* ------------------------------------------------------------------ */
/* Replacing the local game, races, players, games, parts              */
/* ------------------------------------------------------------------ */

type Docs = Map<string, Record<string, unknown>>;

function manifestOf(docs: Docs, user = 'u1'): { gen: string; parts: number; savedAt: string; schema: number; game?: string; lineage?: string } {
  return docs.get(`data/users/${user}/save`) as { gen: string; parts: number; savedAt: string; schema: number; game?: string; lineage?: string };
}

/** The whole save in the fake store, read back as one backup file. */
function storedFile(docs: Docs, user = 'u1'): BackupFile {
  const m = manifestOf(docs, user);
  let text = '';
  for (let i = 0; i < m.parts; i++) text += docs.get(`data/users/${user}/save-${m.gen}-${i}`)?.text as string;
  return JSON.parse(text) as BackupFile;
}

function rows(file: BackupFile, table: string): Record<string, unknown>[] {
  return (file.tables[table] ?? []) as Record<string, unknown>[];
}

/**
 * Another device's save, built on the save in the store right now (as a well-behaved device would:
 * its lineage names that generation). Returns the function that writes it, to be called later.
 */
function otherDeviceSave(docs: Docs, edit: (file: BackupFile) => void, user = 'u1'): () => void {
  const file = storedFile(docs, user);
  edit(file);
  const old = manifestOf(docs, user);
  const gen = `phone${Math.random().toString(36).slice(2, 8)}`;
  const lineage = [old.gen, ...(old.lineage ? old.lineage.split(' ') : [])].join(' ');
  return () => {
    docs.set(`data/users/${user}/save-${gen}-0`, { text: JSON.stringify(file) });
    docs.set(`data/users/${user}/save`, { ...old, gen, parts: 1, lineage });
  };
}

function phoneNote(text: string): Record<string, unknown> {
  const at = new Date().toISOString();
  return { id: `phone-${text}`, createdAt: at, updatedAt: at, date: '2026-11-25', kind: 'life', text, at };
}

/** A store whose first read of a matching document waits until the test lets it go. */
function paused(inner: HostDb, match: (path: string) => boolean): { db: HostDb; reached: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  let reach: () => void = () => undefined;
  const reached = new Promise<void>((r) => (reach = r));
  let hold = true;
  const db: HostDb = {
    doc: (p) => {
      const d = inner.doc(p);
      return {
        ...d,
        get: async () => {
          if (hold && match(p)) {
            hold = false;
            reach();
            await new Promise<void>((r) => (release = r));
          }
          return d.get();
        },
      };
    },
  };
  return { db, reached, release: () => release() };
}

/** A real game exported weeks ago: every row's updatedAt is old. */
async function oldRealBackup(): Promise<BackupFile> {
  await profileRepo.ensure('Jai');
  await profileRepo.update({ onboardedAt: '2026-10-01T00:00:00.000Z', stateOfMeMd: 'the real one' });
  await noteRepo.add('2026-10-01', 'life', 'a real night');
  const file = await exportBackup();
  for (const list of Object.values(file.tables)) {
    for (const row of list as { updatedAt?: string }[]) row.updatedAt = '2026-10-02T00:00:00.000Z';
  }
  return JSON.parse(JSON.stringify(file)) as BackupFile;
}

/** A demo game written today (or, with `demo` false, another real game), already saved to the store by this browser. */
async function demoInStore(store: HostStore, demo = true): Promise<void> {
  await profileRepo.ensure('Someone trying the demo');
  if (demo) await profileRepo.updateSettings({ demo: true });
  await profileRepo.update({ onboardedAt: '2026-11-25T00:00:00.000Z', stateOfMeMd: 'the demo' });
  await noteRepo.add('2026-11-24', 'life', 'a demo night');
  expect(await hostSaveOnce(store)).toMatchObject({ pushed: true });
}

/** A fresh browser: nothing in IndexedDB, localStorage or memory. */
async function freshBrowser(): Promise<void> {
  await resetAll();
  localStorage.clear();
  forgetHostSave();
}

describe('hostSaveOnce after the local game is replaced', () => {
  let store: HostStore;
  let docs: Docs;
  let realBackup: BackupFile;

  beforeEach(async () => {
    await freshBrowser();
    realBackup = await oldRealBackup();
    await resetAll();
    const fake = fakeDb();
    docs = fake.docs;
    store = { db: fake.db, userId: 'u1' };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function expectRealEverywhere(): Promise<void> {
    const browser = await exportBackup();
    for (const file of [browser, storedFile(docs)]) {
      expect(rows(file, 'profile').map((p) => p.stateOfMeMd)).toEqual(['the real one']);
      expect(rows(file, 'notes').map((n) => n.text)).toEqual(['a real night']);
      expect(JSON.stringify(file.tables)).not.toContain('the demo');
      expect(JSON.stringify(file.tables)).not.toContain('a demo night');
    }
  }

  it('writes a restored older backup over a demo in the store, whole', async () => {
    await demoInStore(store);
    await hostReplaceLocal(() => importBackup(realBackup, 'replace'));
    expect(localStorage.getItem('chronicle.host.push')).toBe('u1');
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: true, received: 0 });
    await expectRealEverywhere();
    expect(localStorage.getItem('chronicle.host.push')).toBeNull();
    // Back to normal merging afterwards.
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: false });
    await expectRealEverywhere();
  });

  it('restoring an older backup of the same game: a plain merge keeps the newer rows (the bug), the push does not', async () => {
    await profileRepo.ensure('Jai');
    await profileRepo.update({ onboardedAt: '2026-10-01T00:00:00.000Z', stateOfMeMd: 'as in the backup' });
    await hostSaveOnce(store);
    const backup = await exportBackup();
    await new Promise((r) => setTimeout(r, 5));
    await profileRepo.update({ stateOfMeMd: 'written after the backup' });
    await hostSaveOnce(store);

    await importBackup(backup, 'replace');
    await hostSaveOnce(store);
    // The store's newer profile beats the restored one on updatedAt: the restore is undone.
    expect((await profileRepo.get())?.stateOfMeMd).toBe('written after the backup');

    await hostReplaceLocal(() => importBackup(backup, 'replace'));
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: true });
    expect((await profileRepo.get())?.stateOfMeMd).toBe('as in the backup');
    expect(rows(storedFile(docs), 'profile')[0]?.stateOfMeMd).toBe('as in the backup');
  });

  it('keeps the flag while this browser has no game, and pushes the next game that appears', async () => {
    await demoInStore(store);
    const gen = manifestOf(docs).gen;
    await hostReplaceLocal(resetAll);
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: false, received: 0 });
    expect(manifestOf(docs).gen).toBe(gen);
    expect(await profileRepo.get()).toBeUndefined();
    expect(localStorage.getItem('chronicle.host.push')).toBe('u1');

    await profileRepo.ensure('');
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: true });
    expect(JSON.stringify(storedFile(docs).tables)).not.toContain('a demo night');
  });

  it('a reset does not bring back rows another device edited since this browser last saved', async () => {
    await demoInStore(store);
    otherDeviceSave(docs, (file) => {
      const note = rows(file, 'notes')[0]!;
      note.text = 'edited on the phone';
      note.updatedAt = '2099-01-01T00:00:00.000Z';
    })();
    await hostReplaceLocal(resetAll);
    await profileRepo.ensure('');
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: true });
    expect(await noteRepo.forDate('2026-11-24')).toEqual([]);
    expect(rows(storedFile(docs), 'notes')).toEqual([]);
  });

  it('restores the flag and base when the import throws, so nothing is pushed', async () => {
    await demoInStore(store);
    const base = localStorage.getItem('chronicle.host.base.u1');
    expect(base).not.toBeNull();
    const gen = manifestOf(docs).gen;
    const broken = { ...realBackup, tables: { ...realBackup.tables, notes: 'not a list' } } as unknown as BackupFile;
    await expect(hostReplaceLocal(() => importBackup(broken, 'replace'))).rejects.toThrow(/damaged/);
    expect(localStorage.getItem('chronicle.host.push')).toBeNull();
    expect(localStorage.getItem('chronicle.host.base.u1')).toBe(base);
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: false });
    expect(manifestOf(docs).gen).toBe(gen);
  });

  /** The player's game in the store, newer than `backup` of the same game; then a new browser with nothing in it. */
  async function newerGameInStoreThenNewBrowser(): Promise<BackupFile> {
    await profileRepo.ensure('Jai');
    await profileRepo.update({ onboardedAt: '2026-10-01T00:00:00.000Z', stateOfMeMd: 'as in the backup' });
    await hostSaveOnce(store);
    const backup = await exportBackup();
    await new Promise((r) => setTimeout(r, 5));
    await profileRepo.update({ stateOfMeMd: 'newer, in the store' });
    await hostSaveOnce(store);
    await freshBrowser();
    return backup;
  }

  it('never stores a push flag before the page knows its player; the flag still counts for this page load', async () => {
    const backup = await newerGameInStoreThenNewBrowser();
    // No round has run on this page (the store could not be reached): the player is not known.
    await hostReplaceLocal(() => importBackup(backup, 'replace'));
    expect(localStorage.getItem('chronicle.host.push')).toBeNull();
    // Same page load, the store comes back: the restore the player asked for is pushed.
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: true });
    expect(rows(storedFile(docs), 'profile')[0]?.stateOfMeMd).toBe('as in the backup');
  });

  it('a backup pasted on a page with no store does not overwrite the newer game at the next load', async () => {
    const backup = await newerGameInStoreThenNewBrowser();
    await hostReplaceLocal(() => importBackup(backup, 'replace'));
    forgetHostSave(); // reload: memory is gone, IndexedDB and localStorage stay
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: false });
    expect((await profileRepo.get())?.stateOfMeMd).toBe('newer, in the store');
    expect(rows(storedFile(docs), 'profile')[0]?.stateOfMeMd).toBe('newer, in the store');
  });

  it('ignores an empty push flag left by an older build', async () => {
    const backup = await newerGameInStoreThenNewBrowser();
    await importBackup(backup, 'replace');
    localStorage.setItem('chronicle.host.push', '');
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: false });
    expect(rows(storedFile(docs), 'profile')[0]?.stateOfMeMd).toBe('newer, in the store');
  });

  it('abandons a round already in flight when the game is replaced, and the next round pushes', async () => {
    await demoInStore(store);
    const slow = paused(store.db, (p) => p.endsWith('/save'));
    forgetHostSave(); // so the round reads the parts too
    await noteRepo.add('2026-11-25', 'life', 'demo, after the save');
    const before = new Map(docs);
    const round = hostSaveOnce({ db: slow.db, userId: 'u1' });
    await slow.reached;
    await hostReplaceLocal(() => importBackup(realBackup, 'replace'));
    slow.release();
    expect(await round).toMatchObject({ pushed: false, received: 0, abandoned: true });
    expect(docs).toEqual(before);
    expect((await profileRepo.get())?.stateOfMeMd).toBe('the real one');

    expect(await hostSaveOnce(store)).toMatchObject({ pushed: true });
    await expectRealEverywhere();
  });

  it('abandons a round that starts while the replacement is still running', async () => {
    await demoInStore(store);
    let round: Promise<unknown> | undefined;
    await hostReplaceLocal(async () => {
      round = hostSaveOnce(store);
      await importBackup(realBackup, 'replace');
    });
    expect(await round).toMatchObject({ abandoned: true });
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: true });
    await expectRealEverywhere();
  });

  it('a restore made while the first round of an empty browser is in flight is not overwritten by the store', async () => {
    await demoInStore(store, false);
    await resetAll();
    forgetHostSave();
    const slow = paused(store.db, (p) => p.endsWith('/save'));
    const round = hostSaveOnce({ db: slow.db, userId: 'u1' }); // exports the empty browser, then waits
    await slow.reached;
    await hostReplaceLocal(() => importBackup(realBackup, 'replace'));
    slow.release();
    expect(await round).toMatchObject({ abandoned: true, received: 0 });
    expect((await profileRepo.get())?.stateOfMeMd).toBe('the real one');
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: true });
    await expectRealEverywhere();
  });

  it('the demo seeded while a round is in flight is not mixed with the store', async () => {
    await demoInStore(store, false);
    await resetAll();
    forgetHostSave();
    const slow = paused(store.db, (p) => p.endsWith('/save'));
    const round = hostSaveOnce({ db: slow.db, userId: 'u1' });
    await slow.reached;
    await hostPauseRounds(async () => {
      await profileRepo.ensure('Demo');
      await profileRepo.updateSettings({ demo: true });
      await profileRepo.update({ onboardedAt: '2026-11-25T00:00:00.000Z', stateOfMeMd: 'seeded demo' });
    });
    slow.release();
    expect(await round).toMatchObject({ abandoned: true });
    expect((await profileRepo.get())?.stateOfMeMd).toBe('seeded demo');
    // The next round meets two different games: the real one in the store wins, whole.
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: false });
    expect((await profileRepo.get())?.stateOfMeMd).toBe('the demo');
    expect(rows(storedFile(docs), 'profile')[0]?.stateOfMeMd).toBe('the demo');
  });

  it('still pushes for this page load when localStorage throws', async () => {
    // Another real game in the store, so nothing but the flag lets the restore win.
    await demoInStore(store, false);
    const fail = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(fail);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(fail);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(fail);
    await hostReplaceLocal(() => importBackup(realBackup, 'replace'));
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: true });
    await expectRealEverywhere();
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: false });
  });

  it('hostPushNext alone makes the next round push', async () => {
    await demoInStore(store);
    hostPushNext();
    await noteRepo.add('2026-11-25', 'life', 'kept');
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: true });
    expect(rows(storedFile(docs), 'notes').map((n) => n.text)).toContain('kept');
  });
});

describe('hostSaveOnce with two devices writing at once', () => {
  let docs: Docs;
  let armed: (() => void) | null;
  let when: (path: string) => boolean;
  let store: HostStore;

  beforeEach(async () => {
    await freshBrowser();
    armed = null;
    when = () => false;
    const fake = fakeDb({
      afterSet: (p) => {
        if (armed && when(p)) {
          const write = armed;
          armed = null;
          write();
        }
      },
    });
    docs = fake.docs;
    store = { db: fake.db, userId: 'u1' };
    await startGame();
    await hostSaveOnce(store);
  });

  async function expectBothNotes(): Promise<void> {
    const local = (await noteRepo.forDate('2026-11-25')).map((n) => n.text).sort();
    expect(local).toEqual(['from the laptop', 'from the phone']);
    expect(rows(storedFile(docs), 'notes').map((n) => n.text).sort()).toEqual(['from the laptop', 'from the phone']);
  }

  for (const [name, at] of [
    ['after its parts, before its manifest (caught before writing the manifest)', (p: string) => p.includes('/save-')],
    ['right after its manifest (caught by reading it back)', (p: string) => p.endsWith('/save')],
  ] as const) {
    it(`a device that loses the race ${name} keeps its base, drops its parts and loses no row`, async () => {
      const base = localStorage.getItem('chronicle.host.base.u1');
      const first = manifestOf(docs).gen;
      armed = otherDeviceSave(docs, (f) => f.tables.notes!.push(phoneNote('from the phone')));
      when = at;
      await noteRepo.add('2026-11-25', 'life', 'from the laptop');
      expect(await hostSaveOnce(store)).toMatchObject({ abandoned: true });
      expect(localStorage.getItem('chronicle.host.base.u1')).toBe(base);
      const winner = manifestOf(docs).gen;
      expect(winner.startsWith('phone')).toBe(true);
      // Our parts are gone; the winner's and the generation it was built on are left for the winner to clean.
      const gens = new Set([...docs.keys()].filter((k) => k.includes('/save-')).map((k) => k.split('/save-')[1]!.replace(/-\d+$/, '')));
      expect([...gens].sort()).toEqual([first, winner].sort());

      expect(await hostSaveOnce(store)).toMatchObject({ pushed: true });
      await expectBothNotes();
    });
  }

  it('a lost write the browser could not see does not turn its rows into deletes', async () => {
    const late = otherDeviceSave(docs, (f) => f.tables.notes!.push(phoneNote('from the phone')));
    await noteRepo.add('2026-11-25', 'life', 'from the laptop');
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: true }); // believes it won
    late(); // the phone, built on the save before ours, wins after all
    await hostSaveOnce(store);
    await expectBothNotes();
  });
});

describe('hostSaveOnce for two players in one browser', () => {
  let x: { store: HostStore; docs: Docs };
  let y: { store: HostStore; docs: Docs };

  beforeEach(async () => {
    await freshBrowser();
    const fx = fakeDb();
    const fy = fakeDb();
    x = { store: { db: fx.db, userId: 'x' }, docs: fx.docs };
    y = { store: { db: fy.db, userId: 'y' }, docs: fy.docs };
  });

  async function playerXSaves(real = true): Promise<void> {
    await profileRepo.ensure('Xan');
    if (real) await profileRepo.update({ onboardedAt: '2026-11-01T00:00:00.000Z', stateOfMeMd: 'x' });
    else await profileRepo.updateSettings({ demo: true });
    await noteRepo.add('2026-11-25', 'life', 'x private');
    expect(await hostSaveOnce(x.store)).toMatchObject({ pushed: true });
  }

  async function playerYHasASave(): Promise<void> {
    await profileRepo.ensure('Yan');
    await profileRepo.update({ onboardedAt: '2026-11-02T00:00:00.000Z', stateOfMeMd: 'y' });
    await hostSaveOnce(y.store);
    await freshBrowser();
  }

  it("never pushes another player's game into an empty store", async () => {
    await playerXSaves();
    await expect(hostSaveOnce(y.store)).rejects.toThrow(HostSaveBlocked);
    expect(y.docs.size).toBe(0);
    expect((await profileRepo.get())?.stateOfMeMd).toBe('x');
  });

  it("never merges another player's real game with this player's save", async () => {
    await playerYHasASave();
    await playerXSaves();
    const before = new Map(y.docs);
    await expect(hostSaveOnce(y.store)).rejects.toThrow("another player's game");
    expect(y.docs).toEqual(before);
    expect((await profileRepo.get())?.stateOfMeMd).toBe('x');
  });

  it("lets this player's save replace another player's demo", async () => {
    await playerYHasASave();
    await playerXSaves(false);
    await hostSaveOnce(y.store);
    expect((await profileRepo.get())?.stateOfMeMd).toBe('y');
    expect(JSON.stringify((await exportBackup()).tables)).not.toContain('x private');
  });

  it("a reset of another player's game brings this player's save back, and touches neither save", async () => {
    await playerYHasASave();
    await playerXSaves();
    const xBefore = new Map(x.docs);
    const yBefore = new Map(y.docs);
    await expect(hostSaveOnce(y.store)).rejects.toThrow(HostSaveBlocked);
    await hostReplaceLocal(resetAll);
    await profileRepo.ensure('');
    expect(await hostSaveOnce(y.store)).toMatchObject({ pushed: false });
    expect((await profileRepo.get())?.stateOfMeMd).toBe('y');
    expect(y.docs).toEqual(yBefore);
    expect(x.docs).toEqual(xBefore);
    expect(localStorage.getItem('chronicle.host.push')).toBeNull();
    // From now on the browser is this player's.
    await noteRepo.add('2026-11-25', 'life', 'y again');
    expect(await hostSaveOnce(y.store)).toMatchObject({ pushed: true });
  });

  it("a backup this player restores over another player's game is theirs to push", async () => {
    await playerYHasASave();
    await playerXSaves();
    await expect(hostSaveOnce(y.store)).rejects.toThrow(HostSaveBlocked);
    const backup = (await exportBackup()) as BackupFile;
    const yGame = storedFile(y.docs, 'y');
    await hostReplaceLocal(() => importBackup({ ...backup, tables: yGame.tables }, 'replace'));
    expect(await hostSaveOnce(y.store)).toMatchObject({ pushed: true });
    expect(rows(storedFile(y.docs, 'y'), 'profile')[0]?.stateOfMeMd).toBe('y');
  });

  it('a reset in this browser makes it this player’s, and the next game is saved for them', async () => {
    await playerXSaves();
    await expect(hostSaveOnce(y.store)).rejects.toThrow(HostSaveBlocked);
    await hostReplaceLocal(resetAll);
    await profileRepo.ensure('Yan');
    expect(await hostSaveOnce(y.store)).toMatchObject({ pushed: true });
    expect(JSON.stringify(storedFile(y.docs, 'y').tables)).not.toContain('x private');
    expect(storedFile(x.docs, 'x').tables.notes).toHaveLength(1);
  });
});

describe('hostSaveOnce with two different games', () => {
  let store: HostStore;
  let docs: Docs;

  beforeEach(async () => {
    await freshBrowser();
    const fake = fakeDb();
    docs = fake.docs;
    store = { db: fake.db, userId: 'u1' };
    await profileRepo.ensure('Jai');
    await profileRepo.update({ onboardedAt: '2026-11-01T00:00:00.000Z', stateOfMeMd: 'the real one' });
    await noteRepo.add('2026-11-20', 'life', 'a real night');
    await hostSaveOnce(store);
  });

  it('a demo started after the browser lost its data does not overwrite the real save (the base is of another game)', async () => {
    const gen = manifestOf(docs).gen;
    await resetAll(); // IndexedDB dropped; the base in localStorage survives
    await profileRepo.ensure('Demo');
    await profileRepo.updateSettings({ demo: true });
    await profileRepo.update({ onboardedAt: '2026-11-25T00:00:00.000Z', stateOfMeMd: 'demo' });
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: false });
    expect(manifestOf(docs).gen).toBe(gen);
    expect((await profileRepo.get())?.stateOfMeMd).toBe('the real one');
    expect((await noteRepo.forDate('2026-11-20')).map((n) => n.text)).toEqual(['a real night']);
  });

  it('two real games are never merged without an instruction: nothing changes and the player is told', async () => {
    const gen = manifestOf(docs).gen;
    await freshBrowser();
    await profileRepo.ensure('Jai');
    await profileRepo.update({ onboardedAt: '2026-09-01T00:00:00.000Z', stateOfMeMd: 'an older game' });
    await expect(hostSaveOnce(store)).rejects.toThrow(/two different games/);
    expect(manifestOf(docs).gen).toBe(gen);
    expect((await profileRepo.get())?.stateOfMeMd).toBe('an older game');
    expect(await noteRepo.forDate('2026-11-20')).toEqual([]);
  });

  it('takes a game another device put in the store when this browser changed nothing since its last round', async () => {
    await new Promise((r) => setTimeout(r, 5));
    otherDeviceSave(docs, (f) => {
      const now = new Date().toISOString();
      f.tables = { profile: [{ ...rows(f, 'profile')[0], createdAt: now, updatedAt: now, stateOfMeMd: 'restored elsewhere' }] };
    })();
    await hostSaveOnce(store);
    expect((await profileRepo.get())?.stateOfMeMd).toBe('restored elsewhere');
  });

  it('but not when this browser has changes the store never saw', async () => {
    await new Promise((r) => setTimeout(r, 5));
    otherDeviceSave(docs, (f) => {
      const now = new Date().toISOString();
      f.tables = { profile: [{ ...rows(f, 'profile')[0], createdAt: now, updatedAt: now, stateOfMeMd: 'restored elsewhere' }] };
    })();
    await noteRepo.add('2026-11-25', 'life', 'not saved yet');
    await expect(hostSaveOnce(store)).rejects.toThrow(/two different games/);
    expect((await noteRepo.forDate('2026-11-25')).map((n) => n.text)).toEqual(['not saved yet']);
  });
});

describe('hostUseStoreGame', () => {
  let store: HostStore;
  let docs: Docs;

  beforeEach(async () => {
    await freshBrowser();
    const fake = fakeDb();
    docs = fake.docs;
    store = { db: fake.db, userId: 'u1' };
  });

  async function twoDifferentGames(): Promise<string> {
    await profileRepo.ensure('Jai');
    await profileRepo.update({ onboardedAt: '2026-11-01T00:00:00.000Z', stateOfMeMd: 'the real one' });
    await noteRepo.add('2026-11-20', 'life', 'a real night');
    await hostSaveOnce(store);
    await freshBrowser();
    await profileRepo.ensure('Jai');
    await profileRepo.update({ onboardedAt: '2026-09-01T00:00:00.000Z', stateOfMeMd: 'an older game' });
    await profileRepo.updateSettings({ apiKey: 'sk-kept' });
    await noteRepo.add('2026-11-24', 'life', 'only in this browser');
    await expect(hostSaveOnce(store)).rejects.toThrow(/two different games/);
    return manifestOf(docs).gen;
  }

  it('takes the store’s game whole out of "two different games", and leaves the store as it was', async () => {
    const gen = await twoDifferentGames();
    const before = new Map(docs);
    const report = await hostUseStoreGame(store);
    expect(report).toMatchObject({ pushed: false });
    expect(report.received).toBeGreaterThan(0);
    expect(docs).toEqual(before);
    expect((await profileRepo.get())?.stateOfMeMd).toBe('the real one');
    expect((await noteRepo.forDate('2026-11-20')).map((n) => n.text)).toEqual(['a real night']);
    expect(await noteRepo.forDate('2026-11-24')).toEqual([]);
    // The API key stays in this browser, and still never reaches the store.
    expect((await profileRepo.get())?.settings.apiKey).toBe('sk-kept');
    expect(JSON.stringify([...docs.values()])).not.toContain('sk-kept');
    expect(localStorage.getItem('chronicle.host.push')).toBeNull();
    expect(JSON.parse(localStorage.getItem('chronicle.host.owner') ?? '{}')).toMatchObject({ user: 'u1', game: manifestOf(docs).game });

    // The next rounds are ordinary: nothing to write, then a change here is merged in.
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: false });
    expect(manifestOf(docs).gen).toBe(gen);
    await noteRepo.add('2026-11-25', 'life', 'after the switch');
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: true });
    expect(rows(storedFile(docs), 'notes').map((n) => n.text)).toEqual(['a real night', 'after the switch']);
  });

  it('drops a push this browser was waiting to make', async () => {
    await twoDifferentGames();
    hostPushNext();
    await hostUseStoreGame(store);
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: false });
    expect(rows(storedFile(docs), 'profile')[0]?.stateOfMeMd).toBe('the real one');
  });

  it("also clears another player's game left in this browser", async () => {
    await profileRepo.ensure('Jai');
    await profileRepo.update({ onboardedAt: '2026-11-01T00:00:00.000Z', stateOfMeMd: 'mine' });
    await hostSaveOnce(store);
    await freshBrowser();
    const other: HostStore = { db: fakeDb().db, userId: 'someone-else' };
    await profileRepo.ensure('Other');
    await profileRepo.update({ onboardedAt: '2026-10-01T00:00:00.000Z', stateOfMeMd: 'theirs' });
    await hostSaveOnce(other);
    await expect(hostSaveOnce(store)).rejects.toThrow(HostSaveBlocked);
    await hostUseStoreGame(store);
    expect((await profileRepo.get())?.stateOfMeMd).toBe('mine');
    expect(await hostSaveOnce(store)).toMatchObject({ pushed: false });
  });

  it('changes nothing when the store holds no save, or cannot be read', async () => {
    await profileRepo.ensure('Jai');
    await profileRepo.update({ onboardedAt: '2026-11-01T00:00:00.000Z', stateOfMeMd: 'only here' });
    await expect(hostUseStoreGame(store)).rejects.toThrow(/no save in your Claude account/);
    expect((await profileRepo.get())?.stateOfMeMd).toBe('only here');

    const broken: HostStore = {
      userId: 'u1',
      db: { doc: (path) => ({ get: async () => (path.endsWith('/save') ? { exists: true, data: () => ({ gen: 'g', parts: 1, savedAt: 'x', schema: 1 }) } : { exists: false, data: () => undefined }), set: async () => undefined, delete: async () => undefined }) },
    };
    await expect(hostUseStoreGame(broken)).rejects.toThrow(/missing a part/);
    expect((await profileRepo.get())?.stateOfMeMd).toBe('only here');
  });

  it('refuses a save written by a newer build, changing nothing', async () => {
    await twoDifferentGames();
    const m = docs.get('data/users/u1/save')!;
    docs.set('data/users/u1/save', { ...m, schema: 999 });
    const f = storedFile(docs);
    docs.set(`data/users/u1/save-${String(m.gen)}-0`, { text: JSON.stringify({ ...f, schema: 999 }) });
    for (let i = 1; i < Number(m.parts); i++) docs.delete(`data/users/u1/save-${String(m.gen)}-${i}`);
    docs.set('data/users/u1/save', { ...m, schema: 999, parts: 1 });
    await expect(hostUseStoreGame(store)).rejects.toThrow(/newer/);
    expect((await profileRepo.get())?.stateOfMeMd).toBe('an older game');
  });
});

describe('split', () => {
  it('never ends a part on the first half of a surrogate pair', () => {
    const text = 'abcd😀efgh😀';
    for (const size of [2, 3, 4, 5, 6, 7]) {
      const parts = split(text, size);
      expect(parts.join('')).toBe(text);
      for (const p of parts) expect(p).toBe(new TextDecoder().decode(new TextEncoder().encode(p)));
    }
  });

  it('keeps emoji whole through a store that keeps text as UTF-8', async () => {
    for (const pad of [0, 1]) {
      await freshBrowser();
      const fake = fakeDb({ utf8: true });
      const store = { db: fake.db, userId: 'u1' };
      await startGame();
      const text = `${'x'.repeat(pad)}${'😀'.repeat(40_000)}`;
      await noteRepo.add('2026-11-25', 'life', text);
      await hostSaveOnce(store);
      await freshBrowser();
      await hostSaveOnce(store);
      expect((await noteRepo.forDate('2026-11-25'))[0]?.text).toBe(text);
    }
  });
});
