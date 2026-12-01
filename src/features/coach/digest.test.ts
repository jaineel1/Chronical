import { beforeEach, describe, expect, it } from 'vitest';
import { DIGEST_KEYS, buildDigest } from '@/data/hostDigest';
import { dayLogRepo, profileRepo, resetAll } from '@/data/repo';
import { siriShortcutText } from '@/features/more/siri';

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('the digest carries the daily checks', () => {
  it('lists what is missed today, and blunt only when he turned it on', async () => {
    const noon = new Date('2026-12-01T12:00:00');
    await dayLogRepo.update('2026-12-01', { weightKg: 72 });
    const d = (await buildDigest(noon))!;
    expect(d.missed).toEqual(['sleep', 'morning supplements', 'progress photo']);
    expect(d.blunt).toBe(false);
    await profileRepo.updateSettings({ blunt: true });
    expect((await buildDigest(noon))!.blunt).toBe(true);
    // Before 11:00 nothing is missed yet.
    expect((await buildDigest(new Date('2026-12-01T09:00:00')))!.missed).toEqual([]);
  });

  it('names both fields for Siri', () => {
    expect(DIGEST_KEYS).toContain('missed');
    expect(DIGEST_KEYS).toContain('blunt');
    expect(siriShortcutText('p')).toMatch(/\bmissed\b.*\bblunt\b/);
  });
});
