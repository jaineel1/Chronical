import { beforeEach, describe, expect, it } from 'vitest';
import { profileRepo, resetAll } from '@/data/repo';
import type { BackupFile } from '@/data/types';
import { copyToDrive, driveFileName } from './copy';
import { DRIVE_ARGS, DRIVE_SERVER, driveCreate, driveNeverRan, driveProblem } from './drive';
import { FakeDrive } from './fakeDrive';
import { getDriveFailure, setDriveFailure } from './status';

const now = new Date(2026, 11, 1, 12);

beforeEach(async () => {
  await resetAll();
  setDriveFailure(null);
  await profileRepo.ensure('Test');
  await profileRepo.updateSettings({ apiKey: 'sk-secret-123' });
});

describe('a copy to Google Drive', () => {
  it('makes one new dated file with the backup, the API key left out', async () => {
    const drive = new FakeDrive();
    const r = await copyToDrive(drive, now);
    expect(r.ok).toBe(true);
    expect(drive.calls).toHaveLength(1);
    expect(drive.calls[0]!.server).toBe(DRIVE_SERVER);
    expect(drive.calls[0]!.tool).toBe('create_file');
    expect(Object.keys(drive.calls[0]!.input).sort()).toEqual([DRIVE_ARGS.mimeType, DRIVE_ARGS.name, DRIVE_ARGS.text, DRIVE_ARGS.keep].sort());
    const f = drive.files[0]!;
    expect(f.name).toBe('chronicle-backup-2026-12-01.json');
    expect(f.mimeType).toBe('application/json');
    expect(f.text).not.toContain('sk-secret-123');
    const file = JSON.parse(f.text) as BackupFile;
    expect(file.app).toBe('chronicle');
    expect((file.tables.profile as { id: string }[])[0]!.id).toBe('me');

    const s = (await profileRepo.get())!.settings;
    expect(s.driveBackup?.lastAt).toBe(now.toISOString());
    expect(s.driveBackup?.lastBytes).toBe(new TextEncoder().encode(f.text).length);
    expect(s.apiKey).toBe('sk-secret-123');
    expect(getDriveFailure()).toBeNull();
  });

  it('makes a new file each time and keeps the reminder switch', async () => {
    const drive = new FakeDrive();
    await profileRepo.updateSettings({ driveBackup: { remind: true } });
    await copyToDrive(drive, now);
    await copyToDrive(drive, now);
    expect(drive.files.map((f) => f.id)).toEqual(['file1', 'file2']);
    expect((await profileRepo.get())!.settings.driveBackup?.remind).toBe(true);
  });

  it('keeps a refused consent as a failure, says it plainly, and does not try again', async () => {
    const drive = new FakeDrive();
    drive.failNext.push({ code: 'consent_required' });
    const r = await copyToDrive(drive, now);
    expect(r).toEqual({ ok: false, name: driveFileName(now), code: 'consent_required' });
    expect(drive.calls).toHaveLength(1);
    expect(drive.files).toHaveLength(0);
    expect(getDriveFailure()?.code).toBe('consent_required');
    expect((await profileRepo.get())!.settings.driveBackup).toBeUndefined();
    expect(driveNeverRan('consent_required')).toBe(true);
    expect(driveProblem('consent_required')).toMatch(/allow it/);
  });

  it('a tool error or a lost answer is never repeated', async () => {
    const drive = new FakeDrive();
    drive.failNext.push({ code: 'tool_error' });
    expect((await copyToDrive(drive, now)).ok).toBe(false);
    expect(drive.calls).toHaveLength(1);
    drive.failNext.push({ code: 'server_unavailable' });
    const r = await copyToDrive(drive, now);
    expect(r.ok ? '' : r.code).toBe('server_unavailable');
    expect(drive.calls).toHaveLength(2);
    expect(driveNeverRan('server_unavailable')).toBe(false);
    expect(driveProblem('server_unavailable')).toMatch(/look in Drive/);
  });

  it('reads the id and link from the answer, and a code-less failure is upstream_error', async () => {
    const drive = new FakeDrive();
    expect(await driveCreate(drive, { name: 'a.json', text: '{}' })).toEqual({ id: 'file1', link: 'https://drive.example/file1' });
    const broken = { callTool: async () => Promise.reject(new Error('boom')) };
    await expect(driveCreate(broken, { name: 'a.json', text: '{}' })).rejects.toMatchObject({ code: 'upstream_error' });
  });
});
