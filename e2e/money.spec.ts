import { expect, test, type Page } from '@playwright/test';

/**
 * Money in the claude.ai build: More opens /money with the demo's lines; a line said there reaches a
 * fake host that calls log with spends; the new line is fixed in place, removed and brought back.
 */

function installFakeHost() {
  type Tool = { name: string; execute: (input: unknown) => Promise<unknown> };
  type Opts = { tools?: Tool[]; onText?: (e: { text: string; delta: string }) => void };
  const calls: string[] = [];
  (window as unknown as { __moneyCalls: string[] }).__moneyCalls = calls;
  const sample = Object.assign(
    async (input: unknown, opts: Opts = {}) => {
      const messages = Array.isArray(input) ? (input as { role: string; content: string }[]) : [{ role: 'user', content: String(input) }];
      const last = (messages.filter((m) => m.role === 'user').at(-1)?.content ?? '').split('The conversation starts here.').at(-1)!.toLowerCase();
      let text = 'Noted.';
      if (last.includes('notebooks')) {
        await opts.tools?.find((t) => t.name === 'log')?.execute({ spends: [{ amount: 340, category: 'Stationery', text: 'notebooks' }] });
        text = 'Kept 340 on stationery.';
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

test.describe('money', () => {
  test('the demo month, a line said to Claude, fixed in place, removed and undone', async ({ page }, info) => {
    await page.addInitScript(installFakeHost);
    await startDemo(page);

    await page.goto('/#/more');
    await page.getByRole('link', { name: /^Money/ }).click();
    await expect(page).toHaveURL(/#\/money$/);
    await expect(page.getByTestId('money-page')).toBeVisible();
    // Today's demo coffee is always in this month.
    await expect(page.getByTestId('money-line').filter({ hasText: 'coffee' })).toHaveCount(1);
    await expect(page.getByTestId('money-out')).toContainText('₹');
    await page.screenshot({ path: info.outputPath('screen.png'), fullPage: true });

    // Tell Claude: the talk opens with nothing sent; the line said keeps a spend.
    await page.getByTestId('money-talk-open').click();
    const sheet = page.locator('[data-testid="talk-sheet"], [data-testid="talk-panel"]');
    await expect(sheet).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __moneyCalls: string[] }).__moneyCalls.length)).toBe(0);
    await sheet.getByTestId('voice-text').fill('Spent 340 on notebooks');
    await sheet.getByTestId('voice-send').click();
    await expect(sheet.getByTestId('conversation')).toContainText('Kept 340 on stationery.');
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);

    const line = page.getByTestId('money-line').filter({ hasText: 'notebooks' });
    await expect(line).toContainText('₹340');
    await expect(line).toContainText('stationery');

    // Fix it in place.
    await line.getByTestId('money-edit').click();
    await page.getByTestId('money-amount').fill('360');
    await page.getByTestId('money-amount').press('Enter');
    await expect(page.getByTestId('money-line').filter({ hasText: 'notebooks' })).toContainText('₹360');

    // Remove, then undo.
    await page.getByTestId('money-line').filter({ hasText: 'notebooks' }).getByTestId('money-edit').click();
    await page.getByTestId('money-remove').click();
    await expect(page.getByTestId('money-line').filter({ hasText: 'notebooks' })).toHaveCount(0);
    await page.getByTestId('money-undo').click();
    await expect(page.getByTestId('money-line').filter({ hasText: 'notebooks' })).toContainText('₹360');

    // The month before opens, and next comes back.
    await page.getByTestId('money-prev').click();
    await expect(page).toHaveURL(/#\/money\/\d{4}-\d{2}$/);
    await page.getByTestId('money-next').click();
    await expect(page).toHaveURL(/#\/money$/);
    await page.screenshot({ path: info.outputPath('after.png'), fullPage: true });
  });
});
