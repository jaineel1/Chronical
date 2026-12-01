/**
 * A copy of the whole game in his Google Drive, made only when he presses the button. The file is the
 * existing backup (`exportBackup`) without secrets (`withoutSecrets`, as the sync file): the API key never
 * goes in. Each copy is a new file named by the date; nothing in Drive is overwritten or deleted.
 */
import { exportBackup, profileRepo } from '@/data/repo';
import { withoutSecrets } from '@/data/sync';
import type { SyncTables } from '@/lib/sync/merge';
import type { BackupFile, Settings } from '@/data/types';
export { STALE_DAYS, backupReminder, copyAgeDays } from './age';
import { toDayKey } from '@/lib/dates';
import { DriveCallError, driveCodeOf, driveCreate, type DriveFile, type DriveMcp } from './drive';
import { setDriveFailure } from './status';

export type DriveBackup = NonNullable<Settings['driveBackup']>;

export function driveFileName(now: Date = new Date()): string {
  return `chronicle-backup-${toDayKey(now)}.json`;
}

/** The backup as it goes to Drive: the existing export, the API key taken out. */
export async function driveBackupText(): Promise<string> {
  const b = await exportBackup();
  const file: BackupFile = { ...b, tables: withoutSecrets(b.tables as SyncTables) as BackupFile['tables'] };
  return JSON.stringify(file);
}

export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export type CopyResult = { ok: true; name: string; bytes: number; file: DriveFile } | { ok: false; name: string; code: string };

/** One copy, on his click. Never retried: a failure is returned with its code and kept for the screen. */
export async function copyToDrive(mcp: DriveMcp, now: Date = new Date()): Promise<CopyResult> {
  const name = driveFileName(now);
  try {
    const text = await driveBackupText();
    const bytes = byteLength(text);
    const file = await driveCreate(mcp, { name, text });
    await profileRepo.updateSettingsWith((s) => ({ driveBackup: { ...s.driveBackup, lastAt: now.toISOString(), lastBytes: bytes } }));
    setDriveFailure(null);
    return { ok: true, name, bytes, file };
  } catch (e) {
    const code = e instanceof DriveCallError ? e.code : driveCodeOf(e);
    setDriveFailure({ at: now.getTime(), code, name });
    return { ok: false, name, code };
  }
}

export async function setDriveRemind(on: boolean): Promise<void> {
  await profileRepo.updateSettingsWith((s) => ({ driveBackup: { ...s.driveBackup, remind: on } }));
}

const KB = 1024;
export function sizeWords(bytes: number | undefined): string {
  if (typeof bytes !== 'number' || bytes < 0) return '';
  if (bytes < KB) return `${bytes} bytes`;
  if (bytes < KB * KB) return `${Math.round(bytes / KB)} KB`;
  return `${(bytes / KB / KB).toFixed(1)} MB`;
}
