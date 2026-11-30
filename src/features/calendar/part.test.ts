import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { profileRepo, resetAll } from '@/data/repo';
import { CALENDAR_RULES, calendarContext, calendarPart } from './part';
import { resetMirrorStatus, setMirrorStatus } from './status';

const g = globalThis as { claude?: unknown };
const NOW = new Date(2026, 10, 29, 12, 0, 0);

beforeEach(async () => {
  await resetAll();
  resetMirrorStatus();
  await profileRepo.ensure('Test');
  g.claude = { use: async () => null };
});

afterEach(() => {
  delete g.claude;
});

describe('the calendar part', () => {
  it('adds no tool fields, one screen, and a short rule', () => {
    expect(calendarPart.fields).toBeUndefined();
    expect(calendarPart.run).toBeUndefined();
    expect(calendarPart.screens).toEqual({ calendar: { path: '/calendar', label: 'Google Calendar' } });
    expect(CALENDAR_RULES.length).toBeLessThanOrEqual(400);
    expect(calendarPart.rules?.body).toBe(CALENDAR_RULES);
  });

  it('says it is off, and where to turn it on', async () => {
    expect(await calendarContext(NOW)).toBe('## Calendar\nOff: nothing goes to his Google Calendar. He can turn it on at More, Google Calendar.');
  });

  it('says what goes where, the alert, and the last send', async () => {
    await profileRepo.updateSettings({ calendar: { on: true, calendarId: 'x', calendarName: 'Chronicle', alertMin: 15, what: { routines: false } } });
    setMirrorStatus({ lastAt: new Date(2026, 10, 29, 10, 42).getTime() });
    const text = (await calendarContext(NOW))!;
    expect(text).toBe('## Calendar\nOn: plan blocks, dates go to "Chronicle" as events, alerts 15 minutes before. Last sent at 10:42.');
    expect(text.length).toBeLessThanOrEqual(900);
    setMirrorStatus({ error: 'needs_reauth' });
    expect(await calendarContext(NOW)).toContain('The last send failed (needs_reauth).');
  });

  it('says nothing outside the claude.ai build', async () => {
    delete g.claude;
    expect(await calendarContext(NOW)).toBeUndefined();
    expect(await calendarPart.context?.({ date: '2026-11-29', now: NOW })).toBeUndefined();
  });
});
