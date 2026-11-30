import { expect, test, type Page } from '@playwright/test';
import { FakeStore, hostContext } from './hostFake';

/**
 * The brief, in the claude.ai build: the Brief chip in the Day strip opens /brief, the demo's late item,
 * tomorrow's call and the overdue people show as tiles, a tick clears a late item, Read it to me is there
 * where the host has a voice (the laptop) and not where it has none (the phone). No model call is made.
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

test('the brief shows the demo as tiles, ticks a late item, and offers the voice where there is one', async ({ browser }, info) => {
  const phone = info.project.name === 'phone';
  const store = new FakeStore();
  const context = await hostContext(browser, store, phone ? 'phone' : 'laptop');
  const page = await context.newPage();
  await startDemo(page);

  await page.goto('/#/now');
  await page.getByTestId('hub-brief').click();
  await expect(page).toHaveURL(/#\/brief$/);

  const due = page.getByTestId('brief-due');
  await expect(due).toContainText('Send two references to the cafe owner');
  await expect(due).toContainText('2 days late');
  await expect(page.getByTestId('brief-coming')).toContainText('Call with the dental clinic');
  await expect(page.getByTestId('brief-coming')).toContainText('tomorrow');
  await expect(page.getByTestId('brief-people')).toContainText('Mentor');
  await expect(page.getByTestId('brief-people')).toContainText('21 days, usually 14');
  await expect(page.getByTestId('brief-plan')).toBeVisible();
  if (phone) await expect(page.getByTestId('brief-read')).toHaveCount(0);
  else {
    await page.getByTestId('brief-read').click();
    await expect(page.getByTestId('brief-read').or(page.getByTestId('brief-stop'))).toBeVisible();
  }
  await page.screenshot({ path: info.outputPath('brief.png'), fullPage: true });

  await due.getByLabel('Done: Send two references to the cafe owner').click();
  await expect(page.getByTestId('brief-sections')).not.toContainText('Send two references to the cafe owner');
  await context.close();
});
