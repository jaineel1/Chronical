import { beforeEach, describe, expect, it } from 'vitest';
import { projectRepo } from '@/data/projectRepo';
import { profileRepo, resetAll } from '@/data/repo';
import type { PartRun, PartTool } from '@/features/console/partTypes';
import type { Raw } from '@/features/console/raw';
import { CONTEXT_MAX, WORK_RULES, WORK_SPACE_RULES, workContext, workNote, workPart } from './part';

const today = '2026-12-01';
const noon = new Date(`${today}T12:00:00`);

function runner(tool: PartTool) {
  const kept: string[] = [];
  const problems: string[] = [];
  const run: PartRun = { date: today, now: noon, keep: (t) => kept.push(t), problem: (t) => problems.push(t) };
  return { kept, problems, go: (input: Raw) => workPart.run![tool]!(input, run) };
}
const look = (input: Raw) => workPart.looks!.work!(input, { date: today });

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('budgets', () => {
  it('stays inside 220 bytes on log and on plan, and the text budgets', () => {
    for (const tool of ['log', 'plan'] as const) expect(JSON.stringify(workPart.fields![tool]).length - 2).toBeLessThanOrEqual(220);
    expect(WORK_RULES.length).toBeLessThanOrEqual(500);
    expect(workPart.toolNotes!.length).toBeLessThanOrEqual(500);
    expect(WORK_SPACE_RULES.length).toBeLessThanOrEqual(700);
    for (const d of Object.values(workPart.describe!)) expect(d!.length).toBeLessThanOrEqual(160);
  });
});

describe('plan projects', () => {
  it('does nothing without its field', async () => {
    const r = runner('plan');
    await r.go({ date: 'today', blocks: [] });
    expect([r.kept, r.problems]).toEqual([[], []]);
    expect(await projectRepo.all()).toEqual([]);
  });

  it('creates a project, then updates it by name', async () => {
    const r = runner('plan');
    await r.go({ projects: [{ name: 'Clinic site', client: 'Bloomsberg', dueDate: '2026-12-10', outcome: 'Live with booking', link: 'https://clinic.example.com' }] });
    expect(r.problems).toEqual([]);
    expect(r.kept).toEqual(['New project: Clinic site, due Thu 10 Dec, for Bloomsberg, outcome set, link kept']);
    const r2 = runner('plan');
    await r2.go({ projects: [{ name: 'clinic', status: 'on hold', dueDate: 'none' }] });
    expect(r2.kept).toEqual(['Clinic site: no due date, paused']);
    const [p] = await projectRepo.all();
    expect(p).toMatchObject({ name: 'Clinic site', status: 'paused', client: 'Bloomsberg', link: 'https://clinic.example.com/' });
    expect(p?.dueDate).toBeUndefined();
  });

  it('says what was wrong, and asks between two equal names', async () => {
    await projectRepo.add({ name: 'Clinic site' });
    await projectRepo.add({ name: 'Clinic app' });
    const r = runner('plan');
    await r.go({ projects: [{ name: 'Clinic' }, { name: 'New one', dueDate: '10 Dec', link: 'javascript:alert(1)', status: 'maybe' }, { client: 'x' }, 'junk'] });
    expect(r.problems.join(' ')).toMatch(/could be Clinic app or Clinic site/);
    expect(r.problems.join(' ')).toMatch(/10 Dec .*not a day/);
    expect(r.problems.join(' ')).toMatch(/not an http or https address/);
    expect(r.problems.join(' ')).toMatch(/Status is active, paused or done/);
    expect(r.problems.join(' ')).toMatch(/no name/);
    expect(r.kept).toEqual(['New project: New one']);
    expect((await projectRepo.all()).find((p) => p.name === 'New one')?.link).toBeUndefined();
  });
});

describe('log work', () => {
  it('adds a session for today, keeps a repeat once, and refuses bad minutes and unknown projects', async () => {
    await projectRepo.add({ name: 'Clinic site' });
    const r = runner('log');
    await r.go({ work: [{ project: 'clinic site', minutes: 90, text: 'Booking form' }] });
    expect(r.kept).toEqual(['Clinic site, 1 h 30 min: Booking form (1.5 h this week)']);
    const r2 = runner('log');
    await r2.go({ work: [{ project: 'Clinic site', minutes: 90, text: 'Booking form' }, { project: 'Clinic site', minutes: 0 }, { project: 'Nope', minutes: 30 }, { minutes: 20 }] });
    expect(r2.kept).toEqual(['Already kept: Clinic site, 1 h 30 min']);
    expect(r2.problems).toHaveLength(3);
    expect(r2.problems[1]).toMatch(/No project is called "Nope"/);
    const sessions = await projectRepo.between(today, today);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ date: today, minutes: 90, by: 'claude' });
  });

  it('does nothing without its field and reports an unreadable one', async () => {
    const r = runner('log');
    await r.go({ notes: ['x'] });
    expect([r.kept, r.problems]).toEqual([[], []]);
    await r.go({ work: 'two hours' });
    expect(r.problems).toHaveLength(1);
  });
});

describe('look, context and note', () => {
  it('reads every project, one project with its sessions, and names the one that needs time first', async () => {
    expect(await look({ what: 'work' })).toBe('No projects yet.');
    expect(await workContext({ date: today, now: noon })).toBeUndefined();
    const near = await projectRepo.add({ name: 'Clinic site', client: 'Bloomsberg', dueDate: '2026-12-10', link: 'https://clinic.example.com' });
    const far = await projectRepo.add({ name: 'Inventory', client: 'Carecay', dueDate: '2026-12-31' });
    await projectRepo.add({ name: 'Old', status: 'paused' });
    await projectRepo.addSession({ projectId: near.id, date: today, minutes: 45, text: 'hero' });
    await projectRepo.addSession({ projectId: far.id, date: '2026-11-30', minutes: 180 });

    const all = await look({ what: 'work' });
    expect(all).toContain('- Clinic site: for Bloomsberg, due in 9 days, 45 min this week, 45 min total');
    expect(all).toContain('Old: paused');
    const one = await look({ what: 'work', name: 'clinic' });
    expect(one).toContain('Link: https://clinic.example.com/');
    expect(one).toContain('Tue 1 Dec: 45 min, hero');

    const ctx = (await workContext({ date: today, now: noon }))!;
    expect(ctx.split('\n')[0]).toBe('## Work');
    expect(ctx.split('\n')[1]).toBe('Needs time: Clinic site, due in 9 days, 45 min this week.');
    expect(ctx).toContain('Inventory: for Carecay, due in 30 days, 3 h this week, 3 h total');
    expect(ctx).not.toContain('Old');
    expect(ctx.length).toBeLessThanOrEqual(CONTEXT_MAX);

    expect(await workNote(`/work/${near.id}`, { date: today })).toMatch(/project Clinic site/);
    expect(await workNote('/work', { date: today })).toMatch(/2 active/);
  });

  it('keeps the context under 500 characters with many projects', async () => {
    for (let i = 0; i < 30; i++) await projectRepo.add({ name: `Project number ${i} with a long name`, client: 'Someone', dueDate: '2026-12-20' });
    expect((await workContext({ date: today, now: noon }))!.length).toBeLessThanOrEqual(CONTEXT_MAX);
  });
});
