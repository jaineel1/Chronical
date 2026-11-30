import { hostReplaceLocal } from '@/data/hostSave';
import { SCHEMA_VERSION } from '@/data/migrations';
import { importBackup } from '@/data/repo';
import type { BackupFile } from '@/data/types';
import { isHosted } from '@/lib/claude/host';

/**
 * A backup pasted as text: the way a game moves between the claude.ai build (which cannot download a
 * file or reach GitHub) and the standalone apps. Checked here before any confirmation is shown; the
 * import itself goes through importBackup like a backup file, which migrates an older schema.
 */
export type PastedBackup = { ok: true; file: BackupFile } | { ok: false; error: string };

export function parseBackupText(text: string): PastedBackup {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: 'Paste the backup text first.' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: 'That text is not a whole backup: it does not read as JSON. Copy all of it, from the first { to the last }.' };
  }
  const b = parsed as Partial<BackupFile> | null;
  if (!b || typeof b !== 'object' || b.app !== 'chronicle' || b.version !== 1 || typeof b.tables !== 'object' || b.tables === null) {
    return { ok: false, error: 'That text is not a Chronicle backup.' };
  }
  if (typeof b.schema === 'number' && b.schema > SCHEMA_VERSION) {
    return {
      ok: false,
      error: `That backup was written by a newer version of Chronicle (data version ${b.schema}, this one reads up to ${SCHEMA_VERSION}). Update this device first. Nothing was changed.`,
    };
  }
  return { ok: true, file: b as BackupFile };
}

/**
 * Replace this device's game with a backup, the same way for a file and for pasted text. In the
 * claude.ai build it goes through hostReplaceLocal, so the next save writes it over the copy in the
 * player's Claude account instead of merging with it.
 */
export function restoreBackup(file: BackupFile): Promise<void> {
  return isHosted() ? hostReplaceLocal(() => importBackup(file, 'replace')) : importBackup(file, 'replace');
}
