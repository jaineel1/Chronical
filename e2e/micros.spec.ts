import { expect, test } from '@playwright/test';

/**
 * Micronutrients and supplements on the Food screen, with a host that answers nothing: the demo's two
 * supplements count only once their check is ticked, and one taken off comes back with Undo.
 */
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

test('food: supplements count when ticked, show against the daily value, and can be removed and put back', async ({ page }) => {
  await page.addInitScript(installFakeHost);
  await page.goto('/');
  await page.getByRole('button', { name: /try the demo first/i }).click();
  await expect(page.getByTestId('tile-now')).toBeVisible();
  await page.goto('/#/food');

  const supps = page.getByTestId('food-supplements');
  await supps.scrollIntoViewIfNeeded();
  await expect(supps.getByTestId('supp-row')).toHaveCount(2);
  await expect(supps).toContainText('Vitamin D3');
  await expect(supps).toContainText('Vitamin D 25 mcg');
  await expect(supps).toContainText('Magnesium 200 mg');

  const micros = page.getByTestId('food-micros');
  const am = supps.getByTestId('supp-tick-am');
  // The tick is stored first and shown from the store, so click and wait rather than check().
  await expect(am).not.toBeChecked();
  await expect(micros.getByTestId('micro-vitd')).toHaveCount(0);
  await am.click();
  await expect(am).toBeChecked();
  await expect(micros.getByTestId('micro-total-vitd')).toHaveText('25');
  await expect(micros.getByTestId('micro-vitd')).toContainText('125% of the daily value (20 mcg).');
  await expect(micros.getByTestId('micro-vitd')).toContainText('Food 0, supplements 25.');

  const pm = supps.getByTestId('supp-tick-pm');
  await pm.click();
  await expect(pm).toBeChecked();
  await expect(micros.getByTestId('micro-total-magnesium')).toHaveText('200');
  await expect(micros.getByTestId('micro-over-magnesium')).toHaveCount(0);

  // All 21 on request, and back.
  await micros.getByTestId('micros-all').click();
  await expect(micros.locator('li')).toHaveCount(21);
  await micros.getByTestId('micros-all').click();

  // Remove one: its amounts go, Undo brings it back.
  await supps.getByRole('button', { name: 'Remove Magnesium glycinate' }).click();
  await expect(supps.getByTestId('supp-row')).toHaveCount(1);
  await expect(micros.getByTestId('micro-magnesium')).toHaveCount(0);
  await supps.getByTestId('supp-undo').click();
  await expect(supps.getByTestId('supp-row')).toHaveCount(2);
  await expect(micros.getByTestId('micro-total-magnesium')).toHaveText('200');
});
