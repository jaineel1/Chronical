import { expect, test, type Page } from '@playwright/test';
import { FakeStore, hostContext } from './hostFake';

/**
 * The weekly review, in the claude.ai build: the Week chip in the Day strip opens /week on the last full
 * week of the demo, with checks hit, the one check hit least and the sections; the arrows move a week and
 * stop at this week; "Talk it through with Claude" sends one line on his press.
 */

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

test('the week shows the last full week, moves between weeks, and talks it through on a press', async ({ browser }, info) => {
  const phone = info.project.name === 'phone';
  const store = new FakeStore();
  const context = await hostContext(browser, store, phone ? 'phone' : 'laptop');
  const page = await context.newPage();
  await startDemo(page);

  await page.goto('/#/now');
  await page.getByTestId('hub-week').click();
  await expect(page).toHaveURL(/#\/week$/);
  await expect(page.getByTestId('week-label')).toHaveText('Last week');
  await expect(page.getByTestId('week-hit')).toHaveText(/^\d+ of 63$/);
  await expect(page.getByTestId('week-change')).toContainText(/of 7 days/);
  await expect(page.getByTestId('week-body')).toContainText('Weight:');
  await expect(page.getByTestId('week-routines')).toContainText(/\d+ of \d+ done/);
  await page.screenshot({ path: info.outputPath('week.png'), fullPage: true });

  await page.getByTestId('week-prev').click();
  await expect(page).toHaveURL(/#\/week\/\d{4}-\d{2}-\d{2}$/);
  await expect(page.getByTestId('week-label')).toHaveText(/^Mon \d+ \w+ to Sun \d+ \w+$/);
  await page.getByTestId('week-next').click();
  await expect(page).toHaveURL(/#\/week$/);
  await page.getByTestId('week-next').click();
  await expect(page.getByTestId('week-label')).toHaveText('This week so far');
  await expect(page.getByTestId('week-next')).toHaveCount(0);

  await page.getByTestId('week-talk').click();
  await expect(page.getByText(/Talk my week through with me/).first()).toBeVisible();
  await context.close();
});
