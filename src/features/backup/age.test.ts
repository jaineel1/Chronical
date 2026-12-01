import { describe, expect, it } from 'vitest';
import { backupReminder, copyAgeDays } from './age';

const now = new Date(2026, 11, 1, 12);
const daysAgo = (n: number) => new Date(2026, 11, 1 - n, 12).toISOString();

describe('the backup age', () => {
  it('counts game days since the last copy', () => {
    expect(copyAgeDays(undefined, 4, now)).toBeNull();
    expect(copyAgeDays('nonsense', 4, now)).toBeNull();
    expect(copyAgeDays(daysAgo(0), 4, now)).toBe(0);
    expect(copyAgeDays(daysAgo(9), 4, now)).toBe(9);
  });

  it('reminds only hosted, only with the switch on, only past 7 days', () => {
    const s = (driveBackup: { lastAt?: string; remind?: boolean } | undefined) => ({ rolloverHour: 4, driveBackup });
    expect(backupReminder(s({ lastAt: daysAgo(9), remind: true }), true, now)).toBe('Backup is 9 days old');
    expect(backupReminder(s({ lastAt: daysAgo(9), remind: true }), false, now)).toBeUndefined();
    expect(backupReminder(s({ lastAt: daysAgo(9) }), true, now)).toBeUndefined();
    expect(backupReminder(s({ lastAt: daysAgo(7), remind: true }), true, now)).toBeUndefined();
    expect(backupReminder(s({ lastAt: daysAgo(8), remind: true }), true, now)).toBe('Backup is 8 days old');
    expect(backupReminder(s({ remind: true }), true, now)).toBe('No backup in Google Drive yet');
    expect(backupReminder(s(undefined), true, now)).toBeUndefined();
    expect(backupReminder(undefined, true, now)).toBeUndefined();
  });
});
