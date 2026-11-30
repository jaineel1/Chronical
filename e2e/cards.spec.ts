import { expect, test, type Page } from '@playwright/test';
import { FakeStore, hostContext } from './hostFake';

/** Cards, in the claude.ai build: the demo's 3 due cards (of 6) on the home tile, a whole review by keyboard, then nothing due. */

async function startDemo(page: Page) {
  await page.goto('/');
  await expect(page).toHaveURL(/#\/onboarding/);
  await page.getByRole('button', { name: /try the demo first/i }).click();
  await expect(page).toHaveURL(/#\/$/);
  // The seed writes in several steps: wait until the cards are in, then load the home afresh.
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
  // The last steps of the seed come after the cards: give them a moment before loading afresh.
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByTestId('tiles')).toBeVisible();
}

test('the tile shows the due cards, a keyboard review clears them, and the tile says nothing is due', async ({ browser }, info) => {
  const store = new FakeStore();
  const context = await hostContext(browser, store, info.project.name === 'phone' ? 'phone' : 'laptop');
  const page = await context.newPage();
  await startDemo(page);

  const tile = page.getByTestId('tile-cards');
  await expect(tile.getByTestId('tile-cards-line')).toHaveText('3 due, about 1 minute');
  await tile.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('cards-tile.png') });

  await tile.getByTestId('tile-cards-review').click();
  await expect(page).toHaveURL(/#\/cards\/review$/);
  await expect(page.getByTestId('review-progress')).toHaveText('1 of 3');

  for (let i = 1; i <= 3; i++) {
    await expect(page.getByTestId('review-progress')).toHaveText(`${i} of 3`);
    await expect(page.getByTestId('review-answer')).toHaveCount(0);
    await page.keyboard.press('Space');
    await expect(page.getByTestId('review-answer')).toBeVisible();
    if (i === 1) {
      // The grade buttons stay on screen, above the nav, under the answer.
      const box = await page.getByTestId('grade-good').boundingBox();
      const view = page.viewportSize()!;
      expect(box && box.y + box.height <= view.height).toBe(true);
      expect(box!.height).toBeGreaterThanOrEqual(48);
      await page.screenshot({ path: info.outputPath('cards-review.png') });
    }
    await page.keyboard.press('3');
  }
  await expect(page.getByTestId('review-done')).toContainText('3 reviewed, 3 recalled. Next: 1 tomorrow.');
  await page.screenshot({ path: info.outputPath('cards-done.png') });

  await page.goto('/#/');
  await expect(page.getByTestId('tile-cards-line')).toHaveText('Nothing due. Next: 1 tomorrow.');
  await expect(page.getByTestId('tile-cards-review')).toHaveCount(0);

  await page.goto('/#/cards');
  await expect(page.getByTestId('deck-row')).toHaveCount(1);
  await page.getByTestId('deck-row').click();
  await expect(page.getByTestId('deck-card')).toHaveCount(6);
  await page.screenshot({ path: info.outputPath('cards-deck.png'), fullPage: true });
  await context.close();
});
