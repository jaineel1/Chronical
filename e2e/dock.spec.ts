import { expect, test, type Page } from '@playwright/test';

/**
 * The floating assistant (round 9): on /food the orb opens the conversation in place (a floating panel
 * on a wide screen, the sheet on a phone), a line sent there is answered there with the Food screen's
 * space in the prompt, the conversation stays open on the way to /goals, and it closes back to the orb.
 * Opening it calls no model.
 */

function installFakeHost() {
  type Opts = { onText?: (e: { text: string; delta: string }) => void; signal?: AbortSignal };
  const calls: string[] = [];
  (window as unknown as { __dockCalls: string[] }).__dockCalls = calls;
  const sample = Object.assign(
    async (input: unknown, opts: Opts = {}) => {
      const messages = Array.isArray(input) ? (input as { role: string; content: string }[]) : [{ role: 'user', content: String(input) }];
      calls.push(messages[0]?.content ?? '');
      const text = 'Paneer and rice fits what is left today.';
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

const calls = (page: Page) => page.evaluate(() => (window as unknown as { __dockCalls: string[] }).__dockCalls);

test.describe('the floating assistant', () => {
  test('talk on /food without leaving it, carry it to /goals, close it', async ({ page }, info) => {
    await page.addInitScript(installFakeHost);
    const phone = info.project.name === 'phone';
    await page.goto('/');
    await expect(page).toHaveURL(/#\/onboarding/);
    await page.getByRole('button', { name: /try the demo first/i }).click();
    await expect(page.getByTestId('tile-now')).toBeVisible();

    // Home: the orb on a phone (beside the Ask bar), none on a wide screen where the column is.
    await expect(page.getByTestId('voice-dock')).toHaveCount(phone ? 1 : 0);

    await page.goto('/#/food');
    await expect(page.getByTestId('food-week')).toBeVisible();
    const orb = page.getByTestId('voice-dock');
    await expect(orb).toHaveAttribute('aria-expanded', 'false');
    await orb.click();

    const box = page.getByTestId(phone ? 'talk-sheet' : 'talk-panel');
    await expect(box).toBeVisible();
    await expect(box.getByTestId('conversation')).toBeVisible();
    await expect(page).toHaveURL(/#\/food$/);
    expect(await calls(page)).toHaveLength(0);
    if (!phone) {
      await expect(orb).toHaveAttribute('aria-expanded', 'true');
      await expect(box).toHaveAttribute('aria-modal', 'false');
      // The panel sits above the orb, inside the window, and leaves the rail alone.
      const [p, o] = await Promise.all([box.boundingBox(), orb.boundingBox()]);
      expect(p && o && p.y + p.height <= o.y).toBe(true);
      expect(p && p.y >= 24 && p.x > 104).toBe(true);
      // Not modal: the Food screen behind is still there and usable.
      await expect(page.getByTestId('food-week')).toBeVisible();
    }
    await page.screenshot({ path: info.outputPath('open.png') });

    await box.getByTestId('voice-text').fill('what should I eat tonight');
    await box.getByTestId('voice-send').click();
    await expect(box.getByTestId('conversation')).toContainText('Paneer and rice fits what is left today.');
    await expect(page).toHaveURL(/#\/food$/);
    const sent = await calls(page);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('He is on the Food screen.');
    await page.screenshot({ path: info.outputPath('answered.png') });

    // Still open on the way to Goals, with the same talk.
    await page.goto('/#/goals');
    await expect(page.getByTestId(phone ? 'talk-sheet' : 'talk-panel')).toBeVisible();
    await expect(page.getByTestId('conversation')).toContainText('Paneer and rice fits what is left today.');
    if (!phone) await expect(page.getByTestId('goal-list')).toBeVisible();
    await page.screenshot({ path: info.outputPath('goals.png') });

    // Close it: on a wide screen with Escape from inside, focus back on the orb; on a phone with its button.
    if (phone) await page.getByTestId('conversation-close').click();
    else {
      await page.getByTestId('voice-text').focus();
      await page.keyboard.press('Escape');
      await expect(orb).toBeFocused();
    }
    await expect(page.getByTestId('talk-sheet')).toHaveCount(0);
    await expect(page.getByTestId('talk-panel')).toHaveCount(0);
    await expect(orb).toHaveAttribute('aria-expanded', 'false');
    await expect(page).toHaveURL(/#\/goals$/);
    expect(await calls(page)).toHaveLength(1);
  });
});
