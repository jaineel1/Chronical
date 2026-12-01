/** How old the copy in Drive is, and the reminder line. Pure: no data, host or Drive imports. */
import type { Settings } from '@/data/types';
import { DEFAULT_ROLLOVER_HOUR, daysBetween, todayKey } from '@/lib/dates';

/** Days after which a copy counts as old and the reminder shows. */
export const STALE_DAYS = 7;

/** Whole game days since the last copy, or null when there is none (or the date does not read). */
export function copyAgeDays(lastAt: string | undefined, rolloverHour = DEFAULT_ROLLOVER_HOUR, now: Date = new Date()): number | null {
  if (!lastAt) return null;
  const then = new Date(lastAt);
  if (Number.isNaN(then.getTime())) return null;
  return Math.max(0, daysBetween(todayKey(rolloverHour, then), todayKey(rolloverHour, now)));
}

/**
 * The reminder line, or undefined: only in the claude.ai build, only with the switch on, and only when there
 * is no copy yet or the last one is older than STALE_DAYS.
 */
export function backupReminder(settings: Pick<Settings, 'driveBackup' | 'rolloverHour'> | undefined, hosted: boolean, now: Date = new Date()): string | undefined {
  const d = settings?.driveBackup;
  if (!hosted || !d?.remind) return undefined;
  const age = copyAgeDays(d.lastAt, settings?.rolloverHour ?? DEFAULT_ROLLOVER_HOUR, now);
  if (age === null) return 'No backup in Google Drive yet';
  return age > STALE_DAYS ? `Backup is ${age} days old` : undefined;
}
