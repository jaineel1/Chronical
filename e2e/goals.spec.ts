import { expect, test, type Page } from '@playwright/test';

/**
 * Goals, in the claude.ai build: the demo's marathon goal shows its lines, "Done" on a recommendation
 * moves it to earlier, and a fake host that answers "Talk about this goal" with a `plan` call carrying
 * `goalLines` leaves a new rule and a new recommendation on the page.
 */

function installFakeHost() {
  type Tool = { name: string; execute: (input: unknown) => Promise<unknown> };
  type Opts = { tools?: Tool[]; onText?: (e: { text: string; delta: string }) => void; signal?: AbortSignal };
  const sample = Object.assign(
    async (input: unknown, opts: Opts = {}) => {
      const messages = Array.isArray(input) ? (input as { role: string; content: string }[]) : [{ role: 'user', content: String(input) }];
      const last = (messages.filter((m) => m.role === 'user').at(-1)?.content ?? '').split('The conversation starts here.').at(-1)!.toLowerCase();
      const tool = (name: string) => opts.tools?.find((t) => t.name === name);
      let text = 'Noted.';
      if (last.includes('talk about my goal')) {
        await tool('plan')?.execute({
          date: 'today',
          goalLines: [{ goal: 'marathon', do: ['Eat a banana before the long run'], advice: ['Run the long run with a partner'] }],
        });
        text = 'Two lines are saved for the marathon: a rule to eat before the long run, and a recommendation to run it with a partner.';
      }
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

test('the marathon goal shows its lines, Done moves a recommendation, and a line Claude writes shows', async ({ page }, info) => {
  await page.addInitScript(installFakeHost);
  await startDemo(page);

  const tile = page.getByTestId('tile-goals');
  await expect(tile).toBeVisible({ timeout: 15_000 });
  await expect(tile).toContainText('Sub-4 marathon');
  await expect(tile).toContainText('Move the tempo run to Wednesday');
  await page.screenshot({ path: info.outputPath('goals-tile.png'), fullPage: true });

  await page.goto('/#/goals');
  await page.getByTestId('goal-card').filter({ hasText: 'Sub-4 marathon' }).click();
  await expect(page).toHaveURL(/#\/goals\/.+/);

  await expect(page.getByTestId('lines-do')).toContainText('Long run every Sunday, before 7');
  await expect(page.getByTestId('lines-dont')).toContainText('No two hard days in a row');
  await expect(page.getByTestId('lines-advice')).toContainText('Move the tempo run to Wednesday so Sunday stays fresh');
  await page.screenshot({ path: info.outputPath('goal-page.png'), fullPage: true });

  await page.getByRole('button', { name: 'Done: Move the tempo run to Wednesday so Sunday stays fresh' }).click();
  await expect(page.getByTestId('goal-advice')).toHaveCount(0);
  await page.getByTestId('advice-earlier').locator('summary').click();
  await expect(page.getByTestId('advice-earlier')).toContainText('Move the tempo run to Wednesday so Sunday stays fresh');
  await expect(page.getByTestId('advice-earlier')).toContainText('Done');

  // Claude writes lines through plan's goalLines, and they show on the page.
  await page.getByTestId('goal-talk').click();
  await expect(page.getByTestId('lines-do')).toContainText('Eat a banana before the long run', { timeout: 15_000 });
  await expect(page.getByTestId('lines-advice')).toContainText('Run the long run with a partner');
  await page.screenshot({ path: info.outputPath('goal-page-after.png'), fullPage: true });
});
