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

function dayAhead(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

test('sleep times on the daily check fill the hours; the Cut screen shows the week, the line and the pace', async ({ page }) => {
  await page.addInitScript(installFakeHost);
  await page.goto('/');
  await page.getByRole('button', { name: /try the demo first/i }).click();
  await expect(page.getByTestId('tile-now')).toBeVisible();

  const tile = page.getByTestId('tile-checks');
  await tile.scrollIntoViewIfNeeded();
  await tile.getByTestId('check-sleep-open').click();
  await tile.getByTestId('check-bed-input').fill('11:40pm');
  await tile.getByTestId('check-wake-input').fill('7:10');
  await tile.getByTestId('check-wake-input').press('Enter');
  await expect(tile.getByTestId('check-sleep')).toHaveAttribute('data-state', 'done');
  await expect(tile.getByTestId('check-state-sleep')).toHaveText('Done, 7.5 h, 23:40 to 07:10');

  await page.goto('/#/cut');
  await expect(page.getByTestId('cut-page')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Cut', exact: true }).first()).toBeVisible();
  await expect(page.getByTestId('cut-week-avg')).toContainText('kg');
  await expect(page.getByTestId('cut-trend')).toBeVisible();
  await expect(page.getByTestId('cut-target-figure')).toHaveText('70 kg');
  await expect(page.getByTestId('cut-days-left')).toContainText('70');
  await expect(page.getByTestId('cut-pace-needed')).toContainText('kg a week');
  await expect(page.getByTestId('cut-tight')).toHaveCount(0);
  await expect(page.getByTestId('cut-photos')).toBeVisible();

  // A closer date makes the pace needed above 1% a week: one neutral line, no advice.
  await page.getByTestId('cut-edit').click();
  await page.getByTestId('cut-target-kg').fill('69');
  await page.getByTestId('cut-target-by').fill(dayAhead(30));
  await page.getByTestId('cut-save').click();
  await expect(page.getByTestId('cut-target-figure')).toHaveText('69 kg');
  await expect(page.getByTestId('cut-tight')).toHaveText('The pace needed is above 1% of body weight a week, so this date is tight.');
});
