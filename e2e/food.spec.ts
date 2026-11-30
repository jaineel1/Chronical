import { expect, test, type Page } from '@playwright/test';

/**
 * Food in the claude.ai build: nothing logged yet shows the invitation on the home tile; a meal said
 * to Claude (a fake host that calls log with meals) and a correction (log with mealFixes) move the
 * tile; then the Food screen, where a portion is edited by hand, removed and put back, and the day
 * before is empty. No model call is made by the screen itself.
 */

function installFakeHost() {
  type Tool = { name: string; execute: (input: unknown) => Promise<unknown> };
  type Opts = { tools?: Tool[]; onText?: (e: { text: string; delta: string }) => void; signal?: AbortSignal };
  const calls: string[] = [];
  (window as unknown as { __foodCalls: string[] }).__foodCalls = calls;
  const sample = Object.assign(
    async (input: unknown, opts: Opts = {}) => {
      const messages = Array.isArray(input) ? (input as { role: string; content: string }[]) : [{ role: 'user', content: String(input) }];
      const last = (messages.filter((m) => m.role === 'user').at(-1)?.content ?? '').split('The conversation starts here.').at(-1)!.toLowerCase();
      let text = 'Noted.';
      const log = opts.tools?.find((t) => t.name === 'log');
      if (last.includes('dal rice')) {
        await log?.execute({ meals: [{ name: 'Dal rice', slot: 'lunch', grams: 300, kcal: 450, proteinG: 15, carbsG: 75, fatG: 9 }] });
        text = 'Dal rice is in: 450 kcal so far.';
      } else if (last.includes('400 g')) {
        await log?.execute({ mealFixes: [{ name: 'dal', grams: 400 }] });
        text = 'Made it 400 g: 600 kcal so far.';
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

test.describe('food', () => {
  test('a meal said to Claude, a correction, then the day on the Food screen with a hand edit', async ({ page }, info) => {
    await page.addInitScript(installFakeHost);
    const phone = info.project.name === 'phone';
    await startDemo(page);

    const tile = page.getByTestId('tile-food');
    await expect(tile.getByTestId('tile-food-invite')).toHaveText('Tell Claude what you ate.', { timeout: 15_000 });

    const say = async (line: string) => {
      if (phone) await page.getByTestId('talk-pill').click();
      await expect(page.getByTestId('conversation')).toBeVisible();
      await page.getByTestId('voice-text').fill(line);
      await page.getByTestId('voice-send').click();
    };
    const done = async () => {
      if (phone) {
        await page.getByTestId('conversation-close').click();
        await expect(page.getByTestId('talk-sheet')).toHaveCount(0);
      }
    };

    await say('Had dal rice for lunch, about 300 g');
    await expect(page.getByTestId('conversation')).toContainText('Lunch: Dal rice, about 450 kcal');
    await done();
    await expect(tile.getByTestId('tile-food-kcal')).toContainText('450');
    await tile.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('tile.png') });

    await say('Actually it was 400 g');
    await expect(page.getByTestId('conversation')).toContainText('Dal rice: 400 g');
    await done();
    await expect(tile.getByTestId('tile-food-kcal')).toContainText('600');

    // The day: one portion, rescaled by the correction; no targets yet.
    await page.getByTestId('tile-food-open').click();
    await expect(page).toHaveURL(/#\/food$/);
    await expect(page.getByTestId('portion-row')).toHaveCount(1);
    await expect(page.getByTestId('portion-row')).toContainText('400 g · 600 kcal · P 20 · C 100 · F 12');
    await expect(page.getByTestId('portion-row')).toContainText("Claude's estimate");
    await expect(page.getByTestId('eaten-kcal')).toHaveText('600');
    await expect(page.getByTestId('food-no-targets')).toHaveText('Tell Claude your targets.');
    await expect(page.getByTestId('week-row')).toHaveCount(7);
    await page.screenshot({ path: info.outputPath('day.png'), fullPage: true });

    // A hand edit: his numbers, no model call.
    await page.getByTestId('portion-row').click();
    const form = page.getByTestId('portion-form');
    await form.getByLabel('Calories').fill('620');
    await form.getByLabel('Calories').press('Enter');
    await expect(page.getByTestId('portion-sheet')).toHaveCount(0);
    await expect(page.getByTestId('eaten-kcal')).toHaveText('620');
    await expect(page.getByTestId('portion-row')).toContainText('your numbers');

    // Remove and undo.
    await page.getByTestId('portion-row').click();
    await page.getByTestId('portion-remove').click();
    await expect(page.getByTestId('portion-row')).toHaveCount(0);
    await expect(page.getByTestId('food-removed')).toContainText('Removed Dal rice');
    await page.getByTestId('food-undo').click();
    await expect(page.getByTestId('portion-row')).toHaveCount(1);
    await expect(page.getByTestId('eaten-kcal')).toHaveText('620');

    // The day before is empty; the next arrow comes back and stops at today.
    await page.getByTestId('day-prev').click();
    await expect(page.getByTestId('food-empty')).toHaveText('Nothing logged for this day.');
    await page.getByTestId('day-next').click();
    await expect(page).toHaveURL(/#\/food$/);
    await expect(page.getByTestId('day-next')).toBeDisabled();
  });
});
