import { describe, expect, it } from 'vitest';
import { seedDemo } from '@/data/seed';
import { resetAll } from '@/data/repo';
import { gatherNightlyInput } from '@/features/campfire/gather';
import { todayKey } from '@/lib/dates';
import { buildConsoleContext } from '@/lib/prompt/console';
import { readConsoleExtras } from './queries';

/** Sizes of each "## " section of a prompt, largest first. */
function sizes(md: string): { title: string; chars: number }[] {
  return md
    .split(/\n(?=## )/)
    .map((s) => ({ title: (s.split('\n')[0] ?? '').replace(/^## /, '').slice(0, 50), chars: s.length }))
    .sort((a, b) => b.chars - a.chars);
}

describe('console prompt size', () => {
  it('prints the size of every section on the demo', async () => {
    await resetAll();
    await seedDemo();
    const today = todayKey();
    const at = new Date();
    const input = await gatherNightlyInput(today);
    const x = await readConsoleExtras(today, at, [], true);
    const md = buildConsoleContext(input, x);
    const size = { deep: md.length, steady: buildConsoleContext(input, { ...x, pace: 'steady' }).length, quick: buildConsoleContext(input, { ...x, pace: 'quick' }).length };
    // eslint-disable-next-line no-console
    console.log(`deep ${size.deep} · steady ${size.steady} · quick ${size.quick}\n${sizes(md).map((s) => `${String(s.chars).padStart(6)}  ${s.title}`).join('\n')}`);
    expect(size.quick).toBeLessThan(size.deep);
  });

  it('at quick leaves out the heavy history and says so, and keeps today, the State of Me, the rules, the tools and the parts', async () => {
    await resetAll();
    await seedDemo();
    const today = todayKey();
    const input = await gatherNightlyInput(today);
    const x = await readConsoleExtras(today, new Date(), [], true);
    const talks = [{ date: '2026-11-20', total: 1, turns: [{ who: 'you' as const, text: 'an old talk' }] }];
    const deep = buildConsoleContext(input, { ...x, talks });
    const quick = buildConsoleContext(input, { ...x, talks, pace: 'quick' });
    for (const kept of ['## How the tools work', '## Logged today so far', '## Right now', '## Notes and memory, without being asked', '## Answering fast', ...(x.parts?.blocks ?? []).map((b) => b.split('\n')[0]!)]) {
      expect(quick, kept).toContain(kept);
    }
    expect(quick).toContain('## History shortened');
    expect(quick).toContain('## Last day logged before today');
    for (const left of ['## Recent talks', '## Mind web', '## Potential']) {
      expect(deep, left).toContain(left);
      expect(quick, left).not.toContain(left);
    }
    expect(deep).not.toContain('## History shortened');
    expect(deep).not.toContain('## Answering fast');
    expect(deep).toContain('Make every tool call first, then answer');
    expect(quick).toContain('write your short reply FIRST');
    expect(buildConsoleContext(input, { ...x, pace: 'steady' })).toContain('write your short reply FIRST');
  });
});
