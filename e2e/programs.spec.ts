import { expect, test, type Page } from '@playwright/test';

/**
 * Programs in the claude.ai build: the demo's "Invoicing module" shows its three stages in the goal
 * editor (the third running) and "Stage 3 of 3" on the map; then a fake host that proposes a whole
 * program for "cut to 68", and applies it on "yes", leaves the goal with its stages in the game.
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
      if (last.includes('cut to 68')) {
        await tool('propose')?.execute({
          changes: [
            { kind: 'add_goal', title: 'Cut to 68 kg', pillar: 'Body', why: 'Lighter for the half', targetDate: '2027-03-28', page: 'Cut method', tracker: 'Weight' },
            { kind: 'add_milestone', goal: 'Cut to 68 kg', title: 'Find the deficit', from: '2027-01-04', dueDate: '2027-01-31', focus: '1,900 kcal a day, weigh every morning' },
            { kind: 'add_milestone', goal: 'Cut to 68 kg', title: 'Hold the deficit', from: '2027-02-01', dueDate: '2027-02-28', focus: 'Same kcal, 10k steps' },
            { kind: 'add_milestone', goal: 'Cut to 68 kg', title: 'Last push', from: '2027-03-01', dueDate: '2027-03-28', focus: 'Protect sleep, keep the lifts' },
          ],
        });
        text = 'A program in three stages, waiting for a yes.';
      } else if (/^\W*yes\b/.test(last.trim()) || last.includes('yes, do it')) {
        await tool('decide')?.execute({ apply: 'all' });
        text = 'Done: the program is in.';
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

async function say(page: Page, phone: boolean, line: string, answer: string) {
  if (phone && !(await page.getByTestId('conversation').isVisible())) await page.getByTestId('talk-pill').click();
  await expect(page.getByTestId('conversation')).toBeVisible();
  await page.getByTestId('voice-text').fill(line);
  await page.getByTestId('voice-send').click();
  await expect(page.getByTestId('conversation')).toContainText(answer);
}

async function openGoal(page: Page, title: string) {
  // The phone's talk sheet stays open from screen to screen (round 9): close it first.
  if (await page.getByTestId('talk-sheet').isVisible()) await page.getByTestId('conversation-close').click();
  await page.goto('/#/map');
  const row = page.getByRole('link', { name: new RegExp(title) });
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.click();
  await expect(page).toHaveURL(/#\/edit\/goals\//);
}

test.describe('programs', () => {
  test('the demo program in the goal editor and on the map', async ({ page }, info) => {
    await page.addInitScript(installFakeHost);
    await startDemo(page);

    await page.goto('/#/map');
    const row = page.getByRole('link', { name: /Invoicing module/ });
    await expect(row).toContainText('Stage 3 of 3', { timeout: 15_000 });

    await openGoal(page, 'Invoicing module');
    const stages = page.getByRole('list', { name: 'Stages' }).getByRole('listitem');
    await expect(stages).toHaveCount(3);
    await expect(stages.nth(0)).toContainText('Data model and migrations');
    await expect(stages.nth(0)).toContainText('done');
    await expect(stages.nth(1)).toContainText('PDF generation');
    await expect(stages.nth(2)).toContainText('Send and track');
    await expect(stages.nth(2)).toContainText(/running, day 4 of 9/);
    await expect(page.getByLabel('Stage 1 done')).toBeChecked();
    await expect(page.getByLabel('Stage 3 done')).not.toBeChecked();
    await page.screenshot({ path: info.outputPath('stages.png'), fullPage: true });

    // Two-step remove keeps the stage until it is confirmed, and Keep it backs out.
    await stages.nth(1).getByRole('button', { name: 'Remove stage 2' }).click();
    await expect(page.getByRole('group', { name: 'Remove stage 2' })).toContainText('Remove stage 2, PDF generation?');
    await page.getByRole('button', { name: 'Keep it' }).click();
    await expect(stages).toHaveCount(3);
  });

  test('Claude proposes a program, he says yes, and the goal and its stages exist', async ({ page }, info) => {
    await page.addInitScript(installFakeHost);
    const phone = info.project.name === 'phone';
    await startDemo(page);

    await say(page, phone, 'I want to cut to 68 by March', 'waiting for a yes');
    await expect(page.getByTestId('conversation')).toContainText('Add stage 2 to Cut to 68 kg: Hold the deficit, 1 Feb to 28 Feb');
    await say(page, phone, 'yes', 'Done: the program is in.');

    await openGoal(page, 'Cut to 68 kg');
    const stages = page.getByRole('list', { name: 'Stages' }).getByRole('listitem');
    await expect(stages).toHaveCount(3);
    await expect(stages.nth(0)).toContainText('Find the deficit');
    await expect(stages.nth(0)).toContainText('1,900 kcal a day, weigh every morning');
    await expect(stages.nth(2)).toContainText('Last push');
    await expect(page.getByLabel('Measured by')).toHaveValue('Weight');
    await page.screenshot({ path: info.outputPath('proposed.png'), fullPage: true });
  });
});
