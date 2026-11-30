import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { forgetHostSave, hostSaveOnce } from '@/data/hostSave';
import { NewerDataError, SCHEMA_VERSION } from '@/data/migrations';
import { exportBackup, profileRepo, resetAll } from '@/data/repo';
import { parseBackupText, restoreBackup } from './backupText';

const fixture = (v: number) => readFileSync(`tests/fixtures/backup-schema-${v}.json`, 'utf8');

describe('a pasted backup', () => {
  beforeEach(async () => {
    await resetAll();
    localStorage.clear();
    forgetHostSave();
    await profileRepo.ensure('Before');
  });
  afterEach(() => {
    delete (globalThis as { claude?: unknown }).claude;
  });

  it('refuses text that is not JSON, or not a Chronicle backup, and changes nothing', async () => {
    expect(parseBackupText('')).toMatchObject({ ok: false, error: /Paste the backup/ });
    expect(parseBackupText('{"app":"chronicle","version":1,"tab')).toMatchObject({ ok: false, error: /not a whole backup/ });
    expect(parseBackupText('[1, 2]')).toMatchObject({ ok: false, error: /not a Chronicle backup/ });
    expect(parseBackupText('{"app":"other","version":1,"tables":{}}')).toMatchObject({ ok: false, error: /not a Chronicle backup/ });
    expect((await profileRepo.get())?.displayName).toBe('Before');
  });

  it('refuses a backup from a newer version before anything is asked', () => {
    const newer = JSON.parse(fixture(3)) as Record<string, unknown>;
    newer.schema = SCHEMA_VERSION + 1;
    const r = parseBackupText(JSON.stringify(newer));
    expect(r).toMatchObject({ ok: false, error: /newer version of Chronicle.*Update this device first/ });
  });

  it('and the import refuses it too, if it gets that far', async () => {
    const newer = JSON.parse(fixture(3)) as { schema: number };
    newer.schema = SCHEMA_VERSION + 1;
    await expect(restoreBackup(newer as never)).rejects.toThrow(NewerDataError);
    expect((await profileRepo.get())?.displayName).toBe('Before');
  });

  it('migrates an older backup as it comes in', async () => {
    const r = parseBackupText(`\n  ${fixture(1)}  \n`);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.file.schema ?? 1).toBe(1);
    await restoreBackup(r.file);
    const out = await exportBackup();
    expect(out.schema).toBe(SCHEMA_VERSION);
    expect((await profileRepo.get())?.displayName).toBe('Jaineel');
    expect(out.tables.notes).toEqual([]);
  });

  it('restores a good backup whole, the same as the file would', async () => {
    const text = fixture(3);
    const r = parseBackupText(text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    await restoreBackup(r.file);
    const out = await exportBackup();
    const file = JSON.parse(text) as { tables: Record<string, unknown[]> };
    for (const [name, rows] of Object.entries(file.tables)) expect(out.tables[name]?.length ?? 0, name).toBe(rows.length);
    expect(localStorage.getItem('chronicle.host.push')).toBeNull();
  });

  it('in the claude.ai build, asks the next save to write it over the copy in Claude', async () => {
    (globalThis as { claude?: unknown }).claude = { use: async () => null };
    const docs = new Map<string, Record<string, unknown>>();
    const db = {
      doc: (path: string) => ({
        get: async () => ({ exists: docs.has(path), data: () => docs.get(path) }),
        set: async (data: Record<string, unknown>) => void docs.set(path, data),
        delete: async () => void docs.delete(path),
      }),
    };
    // A round has run on this page, so it knows whose save this is.
    await hostSaveOnce({ db, userId: 'u1' });
    const r = parseBackupText(fixture(3));
    if (!r.ok) throw new Error(r.error);
    await restoreBackup(r.file);
    expect(localStorage.getItem('chronicle.host.push')).toBe('u1');
    expect((await profileRepo.get())?.displayName).toBe('Jaineel');
  });

  it('in the claude.ai build, before the page knows its player, keeps the request for this page load only', async () => {
    (globalThis as { claude?: unknown }).claude = { use: async () => null };
    const r = parseBackupText(fixture(3));
    if (!r.ok) throw new Error(r.error);
    await restoreBackup(r.file);
    expect(localStorage.getItem('chronicle.host.push')).toBeNull();
    expect((await profileRepo.get())?.displayName).toBe('Jaineel');
  });
});
