import { beforeEach, describe, expect, it } from 'vitest';
import { cleanLink, cleanMinutes, projectRepo, totalsFor, weekStart } from './projectRepo';
import { resetAll } from './repo';

beforeEach(async () => {
  await resetAll();
});

describe('cleaning', () => {
  it('keeps whole minutes from 1 to 960', () => {
    expect([cleanMinutes(1), cleanMinutes('90'), cleanMinutes(44.6), cleanMinutes(960)]).toEqual([1, 90, 45, 960]);
    expect([cleanMinutes(0), cleanMinutes(961), cleanMinutes('an hour'), cleanMinutes(true), cleanMinutes(null)]).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it('keeps only http and https links', () => {
    expect(cleanLink('https://github.com/x/y')).toBe('https://github.com/x/y');
    expect(cleanLink('carecay.in')).toBe('https://carecay.in/');
    expect([cleanLink('javascript:alert(1)'), cleanLink('ftp://a.b/c'), cleanLink('not a link'), cleanLink('localhost'), cleanLink(3)]).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });
});

describe('totals', () => {
  it('weeks start on Monday, four bars, the last this week', () => {
    expect(weekStart('2026-12-01')).toBe('2026-11-30');
    expect(weekStart('2026-11-30')).toBe('2026-11-30');
    expect(weekStart('2026-12-06')).toBe('2026-11-30');
  });

  it('adds minutes into the right weeks', async () => {
    const p = await projectRepo.add({ name: 'Site' });
    const mk = (date: string, minutes: number) => ({ id: date + minutes, createdAt: '', updatedAt: '', projectId: p.id, date, minutes });
    const t = totalsFor(p, [mk('2026-12-01', 60), mk('2026-11-30', 30), mk('2026-11-29', 45), mk('2026-11-09', 20), mk('2026-11-01', 100)], '2026-12-01');
    expect(t.weeks).toEqual([20, 0, 45, 90]);
    expect(t.weekMinutes).toBe(90);
    expect(t.totalMinutes).toBe(255);
    expect(t.lastOn).toBe('2026-12-01');
  });
});

describe('projectRepo', () => {
  it('adds, updates, sets status, archives, and lists in need order', async () => {
    const a = await projectRepo.add({ name: ' Clinic  site ', client: 'Bloomsberg', dueDate: '2026-12-10', link: 'javascript:x' });
    expect(a).toMatchObject({ name: 'Clinic site', client: 'Bloomsberg', dueDate: '2026-12-10' });
    expect(a.link).toBeUndefined();
    const b = await projectRepo.add({ name: 'Inventory', dueDate: '2026-12-30' });
    const c = await projectRepo.add({ name: 'Portfolio' });
    await projectRepo.setStatus(c.id, 'paused');
    const d = await projectRepo.add({ name: 'Zeta', status: 'done' });
    expect((await projectRepo.list('2026-12-01')).map((t) => t.project.name)).toEqual(['Clinic site', 'Inventory', 'Portfolio', 'Zeta']);
    await projectRepo.update(b.id, { dueDate: '2026-12-05', client: '' });
    expect((await projectRepo.list('2026-12-01'))[0]?.project.name).toBe('Inventory');
    await expect(projectRepo.update(a.id, { link: 'ftp://x.y' })).rejects.toThrow(/http/);
    await projectRepo.update(a.id, { link: 'https://clinic.example.com' });
    expect((await projectRepo.get(a.id))?.link).toBe('https://clinic.example.com/');
    await projectRepo.setStatus(c.id, 'active');
    expect((await projectRepo.get(c.id))?.status).toBeUndefined();
    await projectRepo.archive(d.id);
    expect((await projectRepo.list('2026-12-01')).map((t) => t.project.name)).not.toContain('Zeta');
    expect((await projectRepo.list('2026-12-01', { archived: true })).map((t) => t.project.name)).toEqual(['Zeta']);
  });

  it('adds, updates, removes and restores sessions', async () => {
    const p = await projectRepo.add({ name: 'Site' });
    const s1 = await projectRepo.addSession({ projectId: p.id, date: '2026-12-01', minutes: 90, text: 'hero' });
    await projectRepo.addSession({ projectId: p.id, date: '2026-11-28', minutes: 30 });
    await expect(projectRepo.addSession({ projectId: p.id, date: '2026-12-01', minutes: 0 })).rejects.toThrow();
    await expect(projectRepo.updateSession(s1.id, { minutes: 2000 })).rejects.toThrow();
    await projectRepo.updateSession(s1.id, { minutes: 75, text: '' });
    expect((await projectRepo.forProject(p.id)).map((s) => [s.date, s.minutes, s.text])).toEqual([['2026-11-28', 30, undefined], ['2026-12-01', 75, undefined]]);
    const gone = await projectRepo.removeSession(s1.id);
    expect(await projectRepo.forProject(p.id)).toHaveLength(1);
    await projectRepo.restoreSession(gone!);
    expect(await projectRepo.between('2026-12-01', '2026-12-01')).toHaveLength(1);
    expect((await projectRepo.list('2026-12-01'))[0]).toMatchObject({ weekMinutes: 75, totalMinutes: 105 });
  });
});
