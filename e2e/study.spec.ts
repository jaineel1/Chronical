import { expect, test, type Page } from '@playwright/test';

/**
 * Study, in the claude.ai build: the demo's nearest exam shows its countdown and readiness, a level step
 * moves the readiness, and a fake host that answers "Ask Claude what to study today" with `log.study`
 * and `plan.subjects` leaves the minutes and a new topic on the page.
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
      if (last.includes('what should i study today')) {
        await tool('log')?.execute({ study: [{ subject: 'discrete', topic: 'recurrences', minutes: 45, level: 1 }] });
        await tool('plan')?.execute({ date: 'today', subjects: [{ name: 'Discrete mathematics', topics: ['Number theory'] }] });
        text = 'Recurrences first: 45 minutes, then Graph theory.';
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

test('the nearest exam counts down, a level step moves readiness, and what Claude logs shows', async ({ page }, info) => {
  await page.addInitScript(installFakeHost);
  await startDemo(page);

  await page.goto('/#/study');
  const next = page.getByTestId('study-next-exam');
  await expect(next).toContainText('Discrete mathematics', { timeout: 15_000 });
  await expect(page.getByTestId('study-countdown')).toHaveText('in 6 days, 08:00');
  await expect(next.getByRole('meter')).toHaveAttribute('aria-valuenow', '47');
  await expect(page.getByTestId('subject-row')).toHaveCount(3);
  await expect(page.getByRole('link', { name: 'Study' }).first()).toBeVisible();
  await page.screenshot({ path: info.outputPath('study-list.png'), fullPage: true });

  // Least ready first: Recurrences (not started). Tap "Read" on it.
  const first = page.getByTestId('study-next').getByTestId('topic-row').first();
  await expect(first).toContainText('Recurrences');
  await first.getByRole('button', { name: 'Recurrences: Read once' }).click();
  await expect(next.getByRole('meter')).toHaveAttribute('aria-valuenow', '53');

  // Claude logs the work and files a topic he named.
  await page.getByTestId('study-ask').click();
  await expect(page.getByTestId('study-next')).toContainText('Number theory', { timeout: 15_000 });
  // On a phone the talk opens as a sheet over the screen: close it.
  if (await page.getByTestId('conversation-close').isVisible()) await page.getByTestId('conversation-close').click();
  await expect(page.getByTestId('talk-sheet')).toHaveCount(0);
  await page.getByTestId('subject-row').filter({ hasText: 'Discrete mathematics' }).click();
  await expect(page).toHaveURL(/#\/study\/.+/);
  const topics = page.getByTestId('subject-topics');
  await expect(topics).toContainText('Number theory', { timeout: 15_000 });
  await expect(topics.getByTestId('topic-row').filter({ hasText: 'Recurrences' })).toContainText('45 min');
  await page.screenshot({ path: info.outputPath('study-subject.png'), fullPage: true });
});
