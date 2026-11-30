import { expect, test, type Page } from '@playwright/test';

/**
 * Trackers in the claude.ai build: the demo's trackers on the home tile, a reading said to Claude
 * (a fake host that calls log with track), then one tracker's screen where a reading is added by
 * hand with no model call and the facts change.
 */

function installFakeHost() {
  type Tool = { name: string; execute: (input: unknown) => Promise<unknown> };
  type Opts = { tools?: Tool[]; onText?: (e: { text: string; delta: string }) => void; signal?: AbortSignal };
  const calls: string[] = [];
  (window as unknown as { __trackerCalls: string[] }).__trackerCalls = calls;
  const sample = Object.assign(
    async (input: unknown, opts: Opts = {}) => {
      const messages = Array.isArray(input) ? (input as { role: string; content: string }[]) : [{ role: 'user', content: String(input) }];
      const last = (messages.filter((m) => m.role === 'user').at(-1)?.content ?? '').split('The conversation starts here.').at(-1)!.toLowerCase();
      let text = 'Noted.';
      if (last.includes('bench')) {
        await opts.tools?.find((t) => t.name === 'log')?.execute({ track: [{ name: 'Bench press', value: 70, note: '6 6 5' }] });
        text = 'Bench press 70 is in. Next push day, get 6 6 6.';
      }
      calls.push(last);
      opts.onText?.({ text, delta: text });
      return { text, truncated: false, modelApplied: 'claude-opus-5-5' };
    },
    { limits: async () => ({ tools: { maxCount: 16 } }) },
  );
  const STORE = '__fakeHostStore';
  const docs = (): Record<string, unknown> => JSON.parse(sessionStorage.getItem(STORE) ?? '{}') as Record<string, unknown>;
  const db = {
    doc: (path: string) => ({
      get: async () => {
        const d = docs()[path];
        const copy = d ? (JSON.parse(JSON.stringify(d)) as Record<string, unknown>) : undefined;
        return { exists: !!copy, data: () => copy };
      },
      set: async (data: unknown) => sessionStorage.setItem(STORE, JSON.stringify({ ...docs(), [path]: data })),
      delete: async () => {
        const next = docs();
        delete next[path];
        sessionStorage.setItem(STORE, JSON.stringify(next));
      },
    }),
  };
  const user = { id: async () => 'player-1' };
  (window as unknown as { claude: unknown }).claude = {
    use: async (name: string) => (name === 'sample' ? sample : name === 'db' ? db : name === 'user' ? user : null),
  };
}

async function startDemo(page: Page) {
  await page.goto('/');
  await expect(page).toHaveURL(/#\/onboarding/);
  await page.getByRole('button', { name: /try the demo first/i }).click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.getByTestId('tile-now')).toBeVisible();
}

test.describe('trackers', () => {
  test('the home tile, a reading said to Claude, and a reading added by hand', async ({ page }, info) => {
    await page.addInitScript(installFakeHost);
    const phone = info.project.name === 'phone';
    await startDemo(page);

    const tile = page.getByTestId('tile-trackers');
    await expect(tile.getByTestId('tile-tracker')).toHaveCount(3, { timeout: 15_000 });
    for (const name of ['Bench press', '5 km run', 'Mock test score']) await expect(tile).toContainText(name);
    await tile.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('tile.png') });

    // Said to Claude: kept under the tracker, shown as a chip, and on the tile.
    if (phone) await page.getByTestId('talk-pill').click();
    await expect(page.getByTestId('conversation')).toBeVisible();
    await page.getByTestId('voice-text').fill('Bench 70, 6 6 5');
    await page.getByTestId('voice-send').click();
    await expect(page.getByTestId('conversation')).toContainText('Bench press 70 kg, 6 6 5');
    if (phone) {
      await page.getByTestId('conversation-close').click();
      await expect(page.getByTestId('talk-sheet')).toHaveCount(0);
    }
    const bench = tile.getByTestId('tile-tracker').filter({ hasText: 'Bench press' });
    await expect(bench).toContainText('70');

    // One tracker: chart, facts, and a reading added by hand.
    await bench.click();
    await expect(page).toHaveURL(/#\/trackers\/.+/);
    await expect(page.getByTestId('tracker-chart')).toBeVisible();
    await expect(page.getByTestId('fact-last')).toHaveText('70 kg, today, 6 6 5');
    const before = await page.getByTestId('fact-trend').textContent();
    const form = page.getByTestId('add-reading');
    await form.getByLabel('Value (kg)').fill('82.5');
    await form.getByLabel('Note').fill('5 5 5');
    await form.getByLabel('Note').press('Enter');
    await expect(page.getByTestId('fact-last')).toHaveText('82.5 kg, today, 5 5 5');
    await expect(page.getByTestId('fact-trend')).not.toHaveText(before ?? '');
    await expect(page.getByTestId('fact-pace')).toContainText('reached');
    await page.getByRole('button', { name: 'All', exact: true }).click();
    await expect(page.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.screenshot({ path: info.outputPath('detail.png'), fullPage: true });

    // The list: every tracker.
    await page.getByRole('link', { name: 'All trackers' }).click();
    await expect(page.getByTestId('tracker-row')).toHaveCount(3);
    await page.screenshot({ path: info.outputPath('list.png'), fullPage: true });
  });
});
