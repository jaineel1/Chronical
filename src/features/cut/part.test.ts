import { beforeEach, describe, expect, it } from 'vitest';
import { dayLogRepo, profileRepo, resetAll } from '@/data/repo';
import { PARTS, runParts } from '@/features/console/parts';
import { cutPart } from './part';

const TODAY = '2026-12-01';
const at = { date: TODAY, now: new Date('2026-12-01T12:00:00') };
const log = (input: Record<string, unknown>) => runParts('log', input, at, [cutPart]);
const target = async () => (await profileRepo.get())?.settings.cut;

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('cutPart', () => {
  it('is registered', () => {
    expect(PARTS).toContain(cutPart);
  });

  it('does nothing when its field is not given', async () => {
    expect(await log({ notes: ['x'] })).toEqual({ kept: [], problems: [] });
  });

  it('sets a target, taking the latest weigh-in as the start', async () => {
    await dayLogRepo.update('2026-11-29', { weightKg: 74.2 });
    const r = await log({ cutTarget: { kg: '70', by: '2027-03-01' } });
    expect(r.problems).toEqual([]);
    expect(r.kept.map((k) => k.text)).toEqual(['Cut target 70 kg by 2027-03-01']);
    expect(await target()).toEqual({ targetKg: 70, byDate: '2027-03-01', startKg: 74.2, startDate: '2026-11-29' });
    // A later change keeps the rest.
    await log({ cutTarget: { by: '2027-04-01' } });
    expect(await target()).toMatchObject({ targetKg: 70, byDate: '2027-04-01', startKg: 74.2 });
  });

  it('accepts the stored names too, and clears', async () => {
    await log({ cutTarget: { targetKg: 68, startKg: 75, startDate: 'yesterday' } });
    expect(await target()).toEqual({ targetKg: 68, startKg: 75, startDate: '2026-11-30' });
    expect((await log({ cutTarget: { clear: true } })).kept[0]?.text).toBe('Cut target cleared');
    expect(await target()).toBeUndefined();
  });

  it('refuses bad input and changes nothing', async () => {
    expect((await log({ cutTarget: 70 })).problems[0]).toMatch(/object/);
    expect((await log({ cutTarget: {} })).problems[0]).toMatch(/needs kg/);
    expect((await log({ cutTarget: { kg: 5 } })).problems[0]).toMatch(/kg from 20 to 300/);
    expect((await log({ cutTarget: { kg: 70, by: 'March' } })).problems[0]).toMatch(/YYYY-MM-DD/);
    expect((await log({ cutTarget: { kg: 70, by: 'yesterday' } })).problems[0]).toMatch(/after today/);
    expect(await target()).toBeUndefined();
  });

  it('gives a short context and a look', async () => {
    expect(await cutPart.context!(at)).toBeUndefined();
    for (let i = 0; i < 14; i++) await dayLogRepo.update(`2026-11-${String(17 + i).padStart(2, '0')}`, { weightKg: 75 - i * 0.1 });
    await dayLogRepo.update(TODAY, { weightKg: 73.5 });
    await log({ cutTarget: { kg: 70, by: '2027-01-01' } });
    const c = (await cutPart.context!(at))!;
    expect(c).toMatch(/^## Cut\nTarget 70 kg by 2027-01-01 \(31 days left\)\. 7-day average/);
    expect(c.length).toBeLessThanOrEqual(300);
    const look = await cutPart.looks!.cut!({ what: 'cut' }, at);
    expect(look).toContain('Target: 70 kg by 2027-01-01 (31 days left).');
    expect(look).toContain('Pace needed: -');
    expect(look).toContain('Weights, 28 days: 11-17 75');
  });
});
