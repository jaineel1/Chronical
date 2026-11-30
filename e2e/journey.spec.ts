import { expect, test, type Page } from '@playwright/test';
import { FakeStore, hostContext } from './hostFake';

/**
 * Journey in the claude.ai build: the home tile shows the day and the running stage of the demo's
 * program; the screen shows Today, the stage and the seeded exam ahead, and So far shows the two
 * closed stages and Day 1. Nothing here calls the model.
 */

async function startDemo(page: Page) {
  await page.goto('/');
  await expect(page).toHaveURL(/#\/onboarding/);
  await page.getByRole('button', { name: /try the demo first/i }).click();
  await expect(page).toHaveURL(/#\/$/);
  // The seed writes in several steps: wait until the last rows (the cards) are in, then load afresh.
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
                  const count = db.transaction('cards', 'readonly').objectStore('cards').count();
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
    .toBeGreaterThanOrEqual(6);
  await page.reload();
  await expect(page.getByTestId('tiles')).toBeVisible();
}

test('the journey tile and screen show the path ahead and so far', async ({ browser }, info) => {
  const store = new FakeStore();
  const context = await hostContext(browser, store, info.project.name === 'phone' ? 'phone' : 'laptop');
  const page = await context.newPage();
  await startDemo(page);

  const tile = page.getByTestId('tile-journey');
  await expect(tile).toBeVisible();
  await expect(tile.getByTestId('journey-day')).toHaveText('Day 23');
  await expect(tile).toContainText('Invoicing module: stage 3 of 3, 5 days left');
  await tile.screenshot({ path: info.outputPath('journey-tile.png') });
  // At half width, as the shell places it beside another tile.
  await tile.evaluate((el) => {
    el.style.width = '175px';
    el.style.gridColumn = 'span 1';
  });
  await tile.screenshot({ path: info.outputPath('journey-tile-half.png') });
  await expect(tile).toContainText('Invoicing module');
  await tile.evaluate((el) => {
    el.style.width = '';
    el.style.gridColumn = '';
  });

  await tile.getByTestId('tile-journey-open').click();
  await expect(page).toHaveURL(/#\/journey$/);
  await expect(page.getByTestId('journey-today')).toContainText('Today');
  await expect(page.getByTestId('journey-today')).toContainText('Day 23');
  await expect(page.getByTestId('journey-stage')).toContainText('Stage 3 of 3: Send and track');
  await expect(page.getByTestId('journey-stage')).toContainText('day 4 of 9, 5 days left');
  await expect(page.getByTestId('journey-ahead')).toContainText('Operating systems mid-sem');
  await page.screenshot({ path: info.outputPath('journey-ahead.png'), fullPage: true });

  await page.getByTestId('journey-view-sofar').click();
  await expect(page).toHaveURL(/#\/journey\/so-far$/);
  await expect(page.getByTestId('journey-sofar')).toContainText('Stage closed: PDF generation');
  await expect(page.getByTestId('journey-sofar')).toContainText('Stage closed: Data model and migrations');
  await expect(page.getByTestId('journey-begin')).toContainText('the game began.');
  await page.screenshot({ path: info.outputPath('journey-sofar.png'), fullPage: true });

  // A link on the path leads to its screen.
  await page.getByRole('link', { name: /Stage closed: PDF generation/ }).click();
  await expect(page).toHaveURL(/#\/edit\/goals\//);
  await context.close();
});
