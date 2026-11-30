import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dayLogRepo, profileRepo, resetAll } from '@/data/repo';
import { todayKey } from '@/lib/dates';
import { onlyLinks } from './CalendarMirror';
import { FakeCalendar, MAIN } from './fakeMcp';
import { markAllowed, mayCallUnasked, passNow, resetLoop } from './loop';
import { getMirrorStatus, resetMirrorStatus } from './status';

const g = globalThis as { claude?: unknown };

beforeEach(async () => {
  await resetAll();
  resetLoop();
  resetMirrorStatus();
  await profileRepo.ensure('Test');
  await profileRepo.updateSettings({ calendar: { on: true, calendarId: MAIN, what: { dated: false, routines: false } } });
  const today = todayKey(4);
  await dayLogRepo.ensure(today);
  await dayLogRepo.update(today, { plan: [{ id: 'b1', start: '23:58', end: '24:00', text: 'Lights out' }] });
});

afterEach(() => {
  delete g.claude;
});

describe('passes', () => {
  it('never make the first call without his click', async () => {
    const fake = new FakeCalendar();
    expect(await mayCallUnasked(fake)).toBe(false);
    expect(await passNow(fake, { byClick: false })).toBeUndefined();
    expect(fake.calls).toEqual([]);
    expect(getMirrorStatus().waiting).toBe(true);
    const r = await passNow(fake, { byClick: true });
    expect(r?.created).toBe(1);
    expect(getMirrorStatus()).toMatchObject({ waiting: false, running: false, last: { created: 1 } });
    expect(getMirrorStatus().lastAt).toBeGreaterThan(0);
    // Once allowed in this view, passes run by themselves.
    expect(await mayCallUnasked(fake)).toBe(true);
  });

  it('run unasked when the host lists the connector as connected, or says it is granted', async () => {
    const fake = new FakeCalendar();
    fake.allowed = true;
    expect(await mayCallUnasked(fake)).toBe(true);
    const other = new FakeCalendar();
    g.claude = { use: async (n: string) => (n === 'permissions' ? { state: async () => 'granted' } : null) };
    expect(await mayCallUnasked(other)).toBe(true);
    g.claude = { use: async (n: string) => (n === 'permissions' ? { state: async () => 'prompt' } : null) };
    expect(await mayCallUnasked(other)).toBe(false);
  });

  it('run one at a time: asks during a pass share the one after it', async () => {
    const fake = new FakeCalendar();
    markAllowed();
    const a = passNow(fake, { byClick: false });
    const b = passNow(fake, { byClick: false });
    const c = passNow(fake, { byClick: true });
    expect(b).toBe(c);
    await Promise.all([a, b, c]);
    expect(fake.calls.filter((x) => x.tool === 'create_event')).toHaveLength(1);
  });

  it('keep the error code for the screen', async () => {
    const fake = new FakeCalendar();
    fake.failNext = [{ code: 'server_not_connected' }];
    await passNow(fake, { byClick: true });
    expect(getMirrorStatus().error).toBe('server_not_connected');
  });
});

describe('the mirror', () => {
  it('ignores changes to its own links', () => {
    expect(onlyLinks({ 'idb://chronicle/calendarLinks/': 1, 'idb://chronicle/calendarLinks/key': 1 })).toBe(true);
    expect(onlyLinks({ 'idb://chronicle/calendarLinks/': 1, 'idb://chronicle/dayLogs/': 1 })).toBe(false);
    expect(onlyLinks({})).toBe(false);
  });
});
