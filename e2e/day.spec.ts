import { expect, test, type Page } from '@playwright/test';

/**
 * The Day place with his header: the demo's /now shows the day, the level in XP and the two buttons; a
 * routine ticks and the ring moves; the arrows go to yesterday and back; Coming up shows its groups;
 * /food shows the same header with working arrows. No model call is made.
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
  await expect(page.getByTestId('tile-now')).toBeVisible();
}

test.describe('day', () => {
  test('the header, the page and the arrows', async ({ page }, info) => {
    await page.addInitScript(installFakeHost);
    await startDemo(page);
    await page.goto('/#/now');

    const header = page.getByTestId('day-header');
    await expect(header).toBeVisible();
    await expect(page.getByTestId('day-eyebrow')).toContainText('Today');
    await expect(page.getByTestId('day-level-text')).toHaveText(/^Day \d+ · Level \d+$/);
    await expect(page.getByTestId('day-xp')).toHaveText(/^\d+ \/ \d+ XP$/);
    await expect(page.getByTestId('day-avatar')).toBeVisible();
    await expect(page.getByTestId('more-menu')).toBeVisible();
    // Nothing overlaps: the level row sits under the date on a phone, beside it on a desktop.
    const d = await page.getByTestId('day-heading').boundingBox();
    const l = await page.getByTestId('day-level').boundingBox();
    if (info.project.name === 'phone') expect(l!.y).toBeGreaterThan(d!.y + d!.height - 1);
    else expect(l!.x).toBeGreaterThan(d!.x + d!.width);

    // A routine ticks and the ring moves.
    const ring = page.getByTestId('today-ring');
    await expect(ring).toHaveAttribute('data-share', '0');
    await page.getByTestId('day-routine').first().locator('input').click();
    await expect(ring).not.toHaveAttribute('data-share', '0');
    await expect(page.getByTestId('routine-xp').first()).toHaveText(/^\+\d+ XP$/);

    // Next up and Coming up.
    await expect(page.getByTestId('next-title')).toBeVisible();
    await expect(page.getByTestId('plan-with-claude')).toBeVisible();
    await expect(page.getByTestId('day-coming-up').getByTestId('coming-row').first()).toBeVisible();
    expect(await page.getByTestId('coming-row').count()).toBeLessThanOrEqual(8);
    await expect(page.getByTestId('coming-late')).toBeVisible();
    await expect(page.getByTestId('clock-title')).toHaveText("The day's clock");

    // Yesterday and back.
    await page.getByTestId('day-prev').click();
    await expect(page).toHaveURL(/#\/now\/\d{4}-\d{2}-\d{2}$/);
    await expect(page.getByTestId('day-eyebrow')).toContainText('Yesterday');
    await expect(page.getByTestId('edit-this-day')).toBeVisible();
    await expect(page.getByTestId('day-coming-up')).toHaveCount(0);
    await page.getByTestId('day-next').click();
    await expect(page).toHaveURL(/#\/now$/);

    // Food: the same header; its arrows move the day, and stop at today.
    await page.goto('/#/food');
    await expect(page.getByTestId('day-header')).toBeVisible();
    await expect(page.getByTestId('day-next')).toBeDisabled();
    await page.getByTestId('day-prev').click();
    await expect(page).toHaveURL(/#\/food\/\d{4}-\d{2}-\d{2}$/);
    await page.getByTestId('day-next').click();
    await expect(page).toHaveURL(/#\/food$/);

    // A screen with no per-day view: no arrows.
    await page.goto('/#/upcoming');
    await expect(page.getByTestId('day-header')).toBeVisible();
    await expect(page.getByTestId('day-prev')).toHaveCount(0);
  });
});
