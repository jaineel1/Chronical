import { expect, test, type Page } from '@playwright/test';

/**
 * Work, in the claude.ai build: the demo's projects show with the nearest due date first and the one
 * that needs time named; a fake host answering "Ask Claude what to work on" logs a session with
 * `log.work` and files a project with `plan.projects`; a session is fixed in place, removed and put back.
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
      if (last.includes('which project should i put time into')) {
        await tool('log')?.execute({ work: [{ project: 'dental clinic', minutes: 90, text: 'Booking form' }] });
        await tool('plan')?.execute({ date: 'today', projects: [{ name: 'Gym app', client: 'Kavan', dueDate: 'tomorrow', outcome: 'Login works' }] });
        text = 'The dental clinic site: due soonest, 1.5 hours this week.';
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

test('projects by due date, Claude logs time and files a project, a session is fixed and undone', async ({ page }, info) => {
  await page.addInitScript(installFakeHost);
  await startDemo(page);

  await page.goto('/#/work');
  await expect(page.getByTestId('work-needs')).toContainText('Dental clinic site', { timeout: 15_000 });
  await expect(page.getByTestId('work-needs')).toContainText('due in 9 days');
  const active = page.getByTestId('work-active').getByTestId('project-row');
  await expect(active).toHaveCount(2);
  await expect(active.first()).toContainText('Dental clinic site');
  await expect(active.nth(1)).toContainText('due in 30 days');
  await expect(page.getByTestId('work-rest')).toContainText('Portfolio rewrite');
  await expect(page.getByRole('link', { name: 'Work' }).first()).toBeVisible();
  await page.screenshot({ path: info.outputPath('work-list.png'), fullPage: true });

  await page.getByTestId('work-ask').click();
  await expect(page.getByTestId('work-active').getByTestId('project-row')).toHaveCount(3, { timeout: 15_000 });
  if (await page.getByTestId('conversation-close').isVisible()) await page.getByTestId('conversation-close').click();
  await expect(page.getByTestId('talk-sheet')).toHaveCount(0);
  await expect(page.getByTestId('work-active').getByTestId('project-row').filter({ hasText: 'Dental clinic site' })).toContainText('1.5 h this week');

  await page.getByTestId('work-active').getByTestId('project-row').filter({ hasText: 'Dental clinic site' }).click();
  await expect(page).toHaveURL(/#\/work\/.+/);
  await expect(page.getByTestId('project-week')).toHaveText('1.5 h');
  const today = page.getByTestId('session-day').first();
  await expect(today).toContainText('today');
  await today.getByTestId('session-row').click();
  await page.getByTestId('session-minutes').fill('1:45');
  await page.getByTestId('session-minutes').press('Enter');
  await expect(page.getByTestId('project-week')).toHaveText('1.8 h');
  await page.screenshot({ path: info.outputPath('work-project.png'), fullPage: true });

  await page.getByTestId('session-day').first().getByTestId('session-row').click();
  await page.getByTestId('session-remove').click();
  await expect(page.getByTestId('project-week')).toHaveText('0 h');
  await page.getByTestId('session-undo').click();
  await expect(page.getByTestId('project-week')).toHaveText('1.8 h');
});
