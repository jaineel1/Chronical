import { expect, test, type Page } from '@playwright/test';

/**
 * The to-do list in the claude.ai build: the demo's to-dos on /todos (late first, by list, done this
 * week), a tick, one added by hand, edit in place, remove with undo, and a line said from the screen
 * that a fake host files with plan todos. Nothing is sent until he says something.
 */

function installFakeHost() {
  type Tool = { name: string; execute: (input: unknown) => Promise<unknown> };
  type Opts = { tools?: Tool[]; system?: string; onText?: (e: { text: string; delta: string }) => void };
  const calls: string[] = [];
  (window as unknown as { __todoCalls: string[] }).__todoCalls = calls;
  const sample = Object.assign(
    async (input: unknown, opts: Opts = {}) => {
      const messages = Array.isArray(input) ? (input as { role: string; content: string }[]) : [{ role: 'user', content: String(input) }];
      const whole = messages.map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n') + (opts.system ?? '');
      const last = (messages.filter((m) => m.role === 'user').at(-1)?.content ?? '').split('The conversation starts here.').at(-1)!.toLowerCase();
      let text = 'Noted.';
      if (last.includes('milk')) {
        await opts.tools?.find((t) => t.name === 'plan')?.execute({ date: 'today', todos: [{ text: 'Buy milk', list: 'errands' }] });
        text = 'Added milk to errands.';
      }
      calls.push(whole.includes('the to-do list') ? 'space' : 'nospace');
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

test('the demo list, a tick, add, edit, remove with undo, and a line said there', async ({ page }, info) => {
  await page.addInitScript(installFakeHost);
  await startDemo(page);

  await page.goto('/#/todos');
  await expect(page.getByRole('link', { name: 'To-do' })).toBeVisible();
  const late = page.getByTestId('todo-group-late');
  await expect(late).toContainText('Renew bike insurance');
  await expect(late).toContainText('2 days late');
  await expect(page.getByTestId('todo-group-college')).toContainText('Email Prof Rao about the lab file');
  await expect(page.getByTestId('todo-group-errands').getByTestId('todo-row')).toHaveCount(2);
  await expect(page.getByTestId('todo-done')).toContainText('Done this week');
  await page.screenshot({ path: info.outputPath('todos.png'), fullPage: true });

  await late.getByLabel('Done: Renew bike insurance').click();
  await expect(page.getByTestId('todo-group-late')).toHaveCount(0);
  await expect(page.getByTestId('todo-done-row')).toHaveCount(2);

  await page.getByTestId('todo-add-text').fill('Book a haircut');
  await page.getByTestId('todo-add-text').press('Enter');
  await expect(page.getByTestId('todo-group-none')).toContainText('Book a haircut');

  await page.getByRole('button', { name: 'Edit Book a haircut' }).click();
  await page.getByTestId('todo-edit-list').fill('errands');
  await page.getByTestId('todo-edit-text').press('Enter');
  await expect(page.getByTestId('todo-group-errands')).toContainText('Book a haircut');

  await page.getByRole('button', { name: 'Edit Pick up laundry' }).click();
  await page.getByTestId('todo-remove').click();
  await expect(page.getByTestId('todo-removed')).toContainText('Removed: Pick up laundry');
  await page.getByTestId('todo-undo').click();
  await expect(page.getByTestId('todo-group-errands')).toContainText('Pick up laundry');

  expect(await page.evaluate(() => (window as unknown as { __todoCalls: string[] }).__todoCalls.length)).toBe(0);
  await page.getByTestId('todo-talk').click();
  const sheet = page.locator('[data-testid="talk-sheet"], [data-testid="talk-panel"]');
  await expect(sheet).toBeVisible();
  await sheet.getByTestId('voice-text').fill('need milk');
  await sheet.getByTestId('voice-send').click();
  await expect(sheet.getByTestId('conversation')).toContainText('Added milk to errands.');
  await page.screenshot({ path: info.outputPath('talk.png') });
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId('todo-group-errands')).toContainText('Buy milk');
  expect(await page.evaluate(() => (window as unknown as { __todoCalls: string[] }).__todoCalls)).toEqual(['space']);
});
