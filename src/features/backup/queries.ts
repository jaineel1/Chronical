/** The Drive backup reminder for screens outside this folder (More's row). No model call, no Drive call. */
import { useProfile } from '@/data/hooks';
import { isHosted } from '@/lib/claude/host';
import { backupReminder } from './age';

/** "Backup is 9 days old" (or "No backup in Google Drive yet") when the switch is on and the copy is old. */
export function useBackupReminder(): string | undefined {
  const profile = useProfile();
  return backupReminder(profile?.settings, isHosted());
}
