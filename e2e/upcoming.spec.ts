import { expect, test, type Page } from '@playwright/test';
import { FakeStore, hostContext } from './hostFake';

/** Coming up, in the claude.ai build: the demo's dated items on the home tile, a tick, and one added on /upcoming. */

async function startDemo(page: Page) {
  await page.goto('/');
  await expect(page).toHaveURL(/#\/onboarding/);
  await page.getByRole('button', { name: /try the demo first/i }).click();
  await expect(page).toHaveURL(/#\/$/);
  // The seed writes in several steps: wait until the dated rows are in, then load the home afresh.
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            new Promise<number>((resolve) => {
              const req = indexedDB.open('chronicle');
              req.onerror = () => resolve(0);
              req.onsuccess = () => {
                const db = req.result;
                try {
                  const count = db.transaction('foods', 'readonly').objectStore('foods').count();
                  count.onsuccess = () => {
                    resolve(count.result);
                    db.close();
                  };
                  count.onerror = () => {
                    resolve(0);
                    db.close();
                  };
                } catch {
                  resolve(0);
                  db.close();
                }
              };
            }),
        ),
      { timeout: 30_000 },
    )
    .toBeGreaterThanOrEqual(7);
  await page.reload();
  await expect(page.getByTestId('tiles')).toBeVisible();
}

test('the tile shows the seeded dates, ticks one, and shows one added on the screen', async ({ browser }, info) => {
  const store = new FakeStore();
  const context = await hostContext(browser, store, info.project.name === 'phone' ? 'phone' : 'laptop');
  const page = await context.newPage();
  await startDemo(page);

  const tile = page.getByTestId('tile-upcoming');
  await expect(tile).toBeVisible();
  await expect(tile).toContainText('Send two references to the cafe owner');
  await expect(tile).toContainText('2 days late');
  await expect(tile).toContainText('Call with the dental clinic');
  await expect(tile).toContainText('Tomorrow 10:00');
  await expect(tile).toContainText('6 h');
  await page.screenshot({ path: info.outputPath('upcoming-tile.png'), fullPage: true });

  const tick = tile.getByLabel('Done: Send two references to the cafe owner');
  await tick.click();
  await expect(tick).toBeChecked();

  await tile.getByTestId('tile-upcoming-open').click();
  await expect(page).toHaveURL(/#\/upcoming$/);
  await expect(page.getByTestId('dated-section-late')).toHaveCount(0);
  await expect(page.getByTestId('dated-closed')).toBeVisible();
  await page.getByTestId('add-text').fill('Logo drafts for the bakery');
  await page.getByTestId('add-hours').fill('3');
  await page.getByTestId('add-text').press('Enter');
  await expect(page.getByTestId('dated-section-today')).toContainText('Logo drafts for the bakery');
  await page.screenshot({ path: info.outputPath('upcoming-screen.png'), fullPage: true });

  await page.goto('/#/');
  await expect(page.getByTestId('tile-upcoming')).toContainText('Logo drafts for the bakery');
  await context.close();
});
