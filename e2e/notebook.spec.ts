import { expect, test, type Page } from '@playwright/test';

/**
 * The notebook in the claude.ai build: the demo's pages on the home tile, a page rewritten by Claude
 * (a fake host that calls remember with pages, by a loose title), the leads table read as stacked
 * rows, and a line edited by hand that then shows as his.
 */

function installFakeHost() {
  type Tool = { name: string; execute: (input: unknown) => Promise<unknown> };
  type Opts = { tools?: Tool[]; onText?: (e: { text: string; delta: string }) => void; signal?: AbortSignal };
  const calls: string[] = [];
  (window as unknown as { __notebookCalls: string[] }).__notebookCalls = calls;
  const sample = Object.assign(
    async (input: unknown, opts: Opts = {}) => {
      const messages = Array.isArray(input) ? (input as { role: string; content: string }[]) : [{ role: 'user', content: String(input) }];
      const last = (messages.filter((m) => m.role === 'user').at(-1)?.content ?? '').split('The conversation starts here.').at(-1)!.toLowerCase();
      let text = 'Noted.';
      if (last.includes('incline')) {
        await opts.tools?.find((t) => t.name === 'remember')?.execute({
          pages: [{ title: 'the training page', body: '## Split\n- Mon, Thu: push (bench, overhead press, incline press)\n- Tue, Fri: pull (rows, pull-ups, curls)\n- Wed, Sat: legs, then an easy 5 km' }],
        });
        text = 'Done: incline press in place of dips on push days.';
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

test.describe('notebook', () => {
  test('the home tile, a page Claude rewrites, and a line he edits', async ({ page }, info) => {
    await page.addInitScript(installFakeHost);
    const phone = info.project.name === 'phone';
    await startDemo(page);

    const tile = page.getByTestId('tile-notebook');
    await expect(tile.getByTestId('tile-page')).toHaveCount(3, { timeout: 15_000 });
    for (const name of ['Training program', 'Study plan: Operating systems', 'Agency leads']) await expect(tile).toContainText(name);
    await expect(tile).toContainText('3 pages');
    await tile.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('tile.png') });

    // Said to Claude: the training page is rewritten, not doubled, and the chip says so.
    if (phone) await page.getByTestId('talk-pill').click();
    await expect(page.getByTestId('conversation')).toBeVisible();
    await page.getByTestId('voice-text').fill('swap dips for incline press');
    await page.getByTestId('voice-send').click();
    await expect(page.getByTestId('conversation')).toContainText('Training program, rewritten');
    if (phone) {
      await page.getByTestId('conversation-close').click();
      await expect(page.getByTestId('talk-sheet')).toHaveCount(0);
    }
    await expect(tile).toContainText('3 pages');

    // The list, then the leads table as stacked rows.
    await tile.getByTestId('tile-notebook-open').click({ position: { x: 8, y: 8 } });
    await expect(page).toHaveURL(/#\/notebook$/);
    await expect(page.getByTestId('page-row')).toHaveCount(3);
    await expect(page.getByTestId('page-row').first()).toContainText('Pinned');
    await page.screenshot({ path: info.outputPath('list.png'), fullPage: true });
    await page.getByTestId('page-row').filter({ hasText: 'Agency leads' }).click();
    await expect(page.getByTestId('page-table')).toContainText('Stage: Proposal sent');
    await page.screenshot({ path: info.outputPath('leads.png'), fullPage: true });

    // One page: read Claude's version, edit a line, and it shows as his.
    await page.getByRole('link', { name: 'All pages' }).click();
    await page.getByTestId('page-row').filter({ hasText: 'Training program' }).click();
    await expect(page.getByTestId('page-body')).toContainText('incline press');
    await expect(page.getByTestId('page-meta')).toContainText('Claude, today');
    await page.getByTestId('page-edit').click();
    const text = page.getByTestId('page-text');
    const body = await text.inputValue();
    await text.fill(body.replace('then an easy 5 km', 'then an easy 6 km'));
    await page.getByTestId('page-save').click();
    await expect(page.getByTestId('page-body')).toContainText('easy 6 km');
    await expect(page.getByTestId('page-meta')).toContainText('You, today');
    await page.screenshot({ path: info.outputPath('page.png'), fullPage: true });
  });
});
