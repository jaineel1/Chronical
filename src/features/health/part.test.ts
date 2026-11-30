import { beforeEach, describe, expect, it } from 'vitest';
import { dayLogRepo, profileRepo, resetAll } from '@/data/repo';
import { PARTS } from '@/features/console/parts';
import { applyHealthLine } from './apply';
import { HEALTH_CONTEXT_CHARS, healthPart } from './part';

const TODAY = '2026-11-30';
const at = { date: TODAY, now: new Date('2026-11-30T12:00:00') };

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('healthPart', () => {
  it('is the last part and adds no tool fields', () => {
    expect(PARTS.at(-1)).toBe(healthPart);
    expect(healthPart.fields).toBeUndefined();
    expect(healthPart.run).toBeUndefined();
  });

  it('says nothing with no Health numbers, even with his own', async () => {
    await dayLogRepo.update(TODAY, { steps: 400, weightKg: 70 });
    expect(await healthPart.context!(at)).toBeUndefined();
  });

  it('gives today and yesterday in one short block', async () => {
    await applyHealthLine('health 2026-11-29 steps=8000 sleep=7.2', { today: TODAY });
    await applyHealthLine('health steps=11352 sleep=6.5 weight=72.4 active=520 resting=58 workout=62 distance=7.2', { today: TODAY });
    await applyHealthLine('health 2026-11-27 steps=1', { today: TODAY });
    const c = (await healthPart.context!(at))!;
    expect(c.startsWith('## Apple Health\n')).toBe(true);
    expect(c).toContain('Today: steps 11,352 · sleep 6.5 h');
    expect(c).toContain('Yesterday: steps 8,000 · sleep 7.2 h.');
    expect(c).not.toContain('steps 1.');
    expect(c.length).toBeLessThanOrEqual(HEALTH_CONTEXT_CHARS);
  });

  it('looks at 14 days, his own numbers marked', async () => {
    const look = healthPart.looks!.health!;
    expect(await look({}, { date: TODAY })).toContain('No Apple Health numbers');
    await applyHealthLine('health 2026-11-25 resting=60', { today: TODAY });
    await dayLogRepo.update(TODAY, { weightKg: 73 });
    await dayLogRepo.update('2026-11-10', { weightKg: 75 });
    const text = await look({}, { date: TODAY });
    expect(text).toContain(`- ${TODAY}: weight 73 kg (his own)`);
    expect(text).toContain('- 2026-11-25: resting heart rate 60 bpm');
    expect(text).not.toContain('2026-11-10');
  });

  it('judges no number in its words', () => {
    const words = `${healthPart.rules!.body} ${healthPart.toolNotes}`.toLowerCase();
    for (const w of ['unhealthy', 'too high', 'too low', 'healthy range']) expect(words).not.toContain(w);
  });
});
