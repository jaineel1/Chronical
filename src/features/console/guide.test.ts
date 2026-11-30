/** remember with Claude's read: what is kept, what is refused, the shelf lines, and the schema's size. */
import { beforeEach, describe, expect, it } from 'vitest';
import { profileRepo, resetAll } from '@/data/repo';
import { runRemember, voiceTools } from './commands';
import { makeHost } from './testHost';

function depth(value: unknown): number {
  if (value === null || typeof value !== 'object') return 0;
  const inner = Array.isArray(value) ? value : Object.values(value as Record<string, unknown>);
  return 1 + Math.max(0, ...inner.map(depth));
}

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('remember: the read', () => {
  it('writes the read at once and reports it on the memory shelf', async () => {
    const { host, kept } = makeHost();
    const r = await runRemember(host, {
      overall: 'Two clients, sleep slipping.',
      areas: [
        { area: 'money', state: '2 clients this month', next: 'Pitch one more dealership' },
        { area: 'Body', state: '82 kg, squat 80 kg', next: 'Squat 3x5 at 82.5 kg' },
      ],
      picks: [{ kind: 'book', title: 'Atomic Habits', by: 'James Clear', why: 'Gym streak broke twice', area: 'body' }],
    });
    const g = (await profileRepo.get())!.guide!;
    expect(g.overall).toBe('Two clients, sleep slipping.');
    expect(g.areas.map((a) => a.area)).toEqual(['money', 'body']);
    expect(g.picks[0]).toMatchObject({ kind: 'book', title: 'Atomic Habits', by: 'James Clear', area: 'body', status: 'new' });
    expect(kept).toEqual([
      { shelf: 'memory', text: 'Read updated: overall, Money, Body' },
      { shelf: 'memory', text: 'Pick: Atomic Habits' },
    ]);
    expect(r.problems).toEqual([]);
  });

  it('refuses bad areas and kinds one by one and keeps the rest', async () => {
    const { host, kept } = makeHost();
    const r = await runRemember(host, {
      areas: [{ area: 'career', state: 'x', next: 'y' }, { area: 'learning', next: 'Two Pomodoros before class' }],
      picks: [
        { kind: 'movie', title: 'Rocky', why: 'w' },
        { kind: 'supplement', title: 'Creatine monohydrate', why: 'Strength block', area: 'gym' },
      ],
    });
    expect(r.problems.join(' ')).toMatch(/"career" is not a life area/);
    expect(r.problems.join(' ')).toMatch(/"movie" is not a kind of pick/);
    expect(r.problems.join(' ')).toMatch(/"gym" is not a life area; "Creatine monohydrate" was kept without one/);
    expect(kept.map((k) => k.text)).toEqual(['Read updated: Learning', 'Pick: Creatine monohydrate']);
  });

  it('drops a pick and never makes it again', async () => {
    const { host, kept } = makeHost();
    await runRemember(host, { picks: [{ kind: 'book', title: 'Deep Work', why: 'Focus' }] });
    await runRemember(host, { dropPicks: ['deep work'] });
    expect(kept.at(-1)?.text).toBe('Pick dismissed: Deep Work');
    await expect(runRemember(host, { picks: [{ kind: 'book', title: 'Deep Work', why: 'Again' }] })).rejects.toThrow(/dismissed/);
  });

  it('keeps the schema inside the host limits', () => {
    const tool = voiceTools(makeHost().host).find((t) => t.name === 'remember')!;
    expect(JSON.stringify(tool.inputSchema).length).toBeLessThanOrEqual(4096);
    expect(tool.description.length).toBeLessThanOrEqual(1024);
    expect(depth(tool.inputSchema)).toBeLessThanOrEqual(7);
  });
});
