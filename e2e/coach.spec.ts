import { expect, test } from '@playwright/test';

/** The claude.ai build, with a host that answers nothing: the tile works with no model call. */
function installFakeHost() {
  const sample = Object.assign(async () => ({ text: 'ok', truncated: false }), { limits: async () => ({ tools: { maxCount: 16 } }) });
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

test('daily check: rows in words, morning supplements tick, a typed weight counts', async ({ page }) => {
  await page.addInitScript(installFakeHost);
  await page.goto('/');
  await page.getByRole('button', { name: /try the demo first/i }).click();
  await expect(page.getByTestId('tile-now')).toBeVisible();
  const tile = page.getByTestId('tile-checks');
  await tile.scrollIntoViewIfNeeded();
  await expect(tile.getByTestId('checks').locator('li')).toHaveCount(9);
  await expect(tile).toContainText('Morning supplements');
  await expect(tile).toContainText('Plan for tomorrow');
  await expect(tile.getByTestId('check-tell')).toBeVisible();
  // Yesterday (Day 22 of the demo) lacks things: the tile says so and offers both ways to fill it in.
  await expect(tile.getByTestId('check-yesterday')).toContainText(/Yesterday is missing \d+: /);
  await expect(tile.getByTestId('check-catch-up')).toBeVisible();
  await expect(tile.getByTestId('check-yesterday-edit')).toHaveAttribute('href', /#\/edit\/day\/\d{4}-\d{2}-\d{2}$/);

  const am = tile.getByTestId('check-suppAm');
  await am.getByTestId('check-tick-suppAm').click();
  await expect(am).toHaveAttribute('data-state', 'done');
  await expect(tile.getByTestId('check-state-suppAm')).toHaveText('Done');

  await tile.getByTestId('check-weight-open').click();
  await tile.getByTestId('check-weight-input').fill('71.8');
  await tile.getByTestId('check-weight-input').press('Enter');
  await expect(tile.getByTestId('check-weight')).toHaveAttribute('data-state', 'done');
  await expect(tile.getByTestId('check-state-weight')).toHaveText('Done, 71.8 kg');

  // The photo row opens the progress screen.
  const photo = tile.getByTestId('check-photo-take');
  if (await photo.count()) {
    await photo.click();
    await expect(page).toHaveURL(/#\/progress/);
  }
});

test('settings: blunt mode is off until he turns it on', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /try the demo/i }).click();
  await expect(page.locator('header')).toContainText(/Day 23/);
  await page.goto('/#/vault/settings');
  const box = page.getByTestId('blunt-mode');
  await expect(box).not.toBeChecked();
  await box.click();
  await expect(box).toBeChecked();
  await page.waitForTimeout(300);
  await page.reload();
  await expect(page.getByTestId('blunt-mode')).toBeChecked();
});
