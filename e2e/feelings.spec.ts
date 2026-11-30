import { expect, test, type Page } from '@playwright/test';

/**
 * Feelings in the claude.ai build: the demo's week on /feelings, one press on the home tile keeps a
 * check-in (with undo), and a line said from the Feelings screen reaches a fake host that calls log
 * with checkin, which adds one more. Nothing is sent until he says something.
 */

function installFakeHost() {
  type Tool = { name: string; execute: (input: unknown) => Promise<unknown> };
  type Opts = { tools?: Tool[]; onText?: (e: { text: string; delta: string }) => void };
  const calls: string[] = [];
  (window as unknown as { __feelCalls: string[] }).__feelCalls = calls;
  const sample = Object.assign(
    async (input: unknown, opts: Opts = {}) => {
      const messages = Array.isArray(input) ? (input as { role: string; content: string }[]) : [{ role: 'user', content: String(input) }];
      const last = (messages.filter((m) => m.role === 'user').at(-1)?.content ?? '').split('The conversation starts here.').at(-1)!.toLowerCase();
      let text = 'I hear you.';
      if (last.includes('wiped')) {
        await opts.tools?.find((t) => t.name === 'log')?.execute({ checkin: { mood: 2, feelings: ['wiped'], note: 'Long day at the agency.' } });
        text = 'That sounds like a long day. What made it heavy?';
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

test.describe('feelings', () => {
  test('the demo week, a press on the tile, and a check-in said to Claude', async ({ page }, info) => {
    await page.addInitScript(installFakeHost);
    await startDemo(page);

    // Home: one press keeps a check-in, and undo is offered.
    const tile = page.getByTestId('tile-feelings');
    await tile.scrollIntoViewIfNeeded();
    await expect(tile.getByTestId('feelings-last')).toContainText('Last: Good, focused');
    await tile.getByTestId('mood-4').click();
    await expect(tile.getByTestId('feelings-kept')).toHaveText('Kept: Good');
    await expect(tile.getByTestId('feelings-undo')).toBeVisible();
    await page.screenshot({ path: info.outputPath('tile.png') });

    // The screen: the demo's week, today's check-ins with the one just kept, the crisis line.
    await page.goto('/#/feelings');
    await expect(page.getByTestId('feelings-page')).toBeVisible();
    await expect(page.getByTestId('bar-day')).toHaveCount(7);
    await expect(page.getByTestId('checkin-row')).toHaveCount(3);
    await expect(page.getByTestId('feelings-named')).toContainText('tired 2');
    await expect(page.getByTestId('crisis-line').getByRole('link', { name: '14416' })).toHaveAttribute('href', 'tel:14416');
    await page.screenshot({ path: info.outputPath('screen.png'), fullPage: true });

    // Talk it through: the talk opens with nothing sent; a line said there keeps a check-in.
    await page.getByTestId('feelings-talk-open').click();
    // The conversation opens in place: the sheet on a phone, the floating panel on a wide screen.
    const sheet = page.locator('[data-testid="talk-sheet"], [data-testid="talk-panel"]');
    await expect(sheet).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __feelCalls: string[] }).__feelCalls.length)).toBe(0);
    await sheet.getByTestId('voice-text').fill('Honestly wiped, maybe a 2');
    await sheet.getByTestId('voice-send').click();
    await expect(sheet.getByTestId('conversation')).toContainText('What made it heavy?');
    await expect(sheet.getByTestId('conversation')).toContainText('Low, wiped');
    await page.screenshot({ path: info.outputPath('talk.png') });
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(page.getByTestId('checkin-row')).toHaveCount(4);
    await expect(page.getByTestId('checkin-row').last()).toContainText('Long day at the agency.');
  });
});
