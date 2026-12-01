import { beforeEach, describe, expect, it } from 'vitest';
import { profileRepo, resetAll } from '@/data/repo';
import { seedDemo } from '@/data/seed';
import { partLook, partLookKinds, partScreens } from '@/features/console/parts';
import { lookWeek, weekPart } from './part';
import { weekFromPath } from './WeekScreen';

describe('the week part', () => {
  beforeEach(async () => {
    await resetAll();
  });

  it('is registered: look kind week and the screen week, no fields', () => {
    expect(partLookKinds()).toContain('week');
    expect(partScreens().week).toEqual({ path: '/week', label: 'Week' });
    expect(partLook('week')).toBe(weekPart.looks!.week);
    expect(weekPart.fields).toBeUndefined();
    expect(weekPart.describe!.look!.length).toBeLessThanOrEqual(160);
    expect(/[a-z][A-Z]/.test(weekPart.toolNotes!)).toBe(false);
  });

  it('reads the demo: last week by default, this week with date today', async () => {
    await seedDemo();
    const last = await lookWeek({ what: 'week' });
    expect(last).toMatch(/^Week Mon \d+ \w+ to Sun \d+ \w+\./);
    expect(last).toContain('Daily checks:');
    expect(last).toContain('Body:');
    expect(last).toContain('Change one thing:');
    const now = await lookWeek({ what: 'week', date: 'today' });
    expect(now).not.toBe(last);
  });

  it('keeps money out with excludeMoney', async () => {
    await seedDemo();
    expect(await lookWeek({ what: 'week', date: 'today' })).toContain('Money:');
    const p = (await profileRepo.get())!;
    await profileRepo.update({ settings: { ...p.settings, excludeMoney: true } });
    const text = await lookWeek({ what: 'week', date: 'today' });
    expect(text).not.toContain('Money:');
    expect(text).not.toContain('₹');
  });

  it('refuses a bad date and a week not started, and a missing game', async () => {
    await expect(lookWeek({ what: 'week' })).rejects.toThrow(/no game/);
    await seedDemo();
    await expect(lookWeek({ what: 'week', date: 'last tuesday' })).rejects.toThrow(/not a day/);
    await expect(lookWeek({ what: 'week', date: '2999-01-01' })).rejects.toThrow(/not started/);
  });

  it('reads a week from the path', () => {
    expect(weekFromPath('2026-11-25')).toBe('2026-11-23');
    expect(weekFromPath('x')).toBeUndefined();
    expect(weekFromPath(undefined)).toBeUndefined();
  });
});
