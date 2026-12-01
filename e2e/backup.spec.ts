import { expect, test, type Page } from '@playwright/test';
import { FakeDriveHost, FakeStore, hostContext, withDrive } from './hostFake';

/**
 * A copy of the game in Google Drive, in the claude.ai build: nothing is called before his click, the
 * reminder shows in More and the Brief until a copy is made, a refused consent says so plainly, and the
 * next click makes one dated file with the backup in it.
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

test('copies the game to Google Drive on his click, with the reminder until it is done', async ({ browser }, info) => {
  const store = new FakeStore();
  const drive = new FakeDriveHost();
  const context = await hostContext(browser, store, info.project.name === 'phone' ? 'phone' : 'laptop');
  await withDrive(context, drive);
  const page = await context.newPage();
  await startDemo(page);

  await page.goto('/#/more');
  const row = page.getByRole('link', { name: /Copy to Google Drive/ });
  await expect(row).toBeVisible();
  await row.click();
  await expect(page.getByTestId('drive-state')).toHaveText('Never copied to Google Drive.');
  expect(drive.calls).toEqual([]);

  await page.getByTestId('drive-remind').click();
  await expect(page.getByTestId('drive-remind')).toBeChecked();
  await expect(page.getByTestId('drive-page')).toContainText('No backup in Google Drive yet');
  await page.goto('/#/more');
  await expect(page.getByTestId('more-row-alert')).toHaveText('No backup in Google Drive yet');
  await page.goto('/#/brief');
  await expect(page.getByText('No backup in Google Drive yet')).toBeVisible();

  await page.goto('/#/backup-drive');
  drive.failNext.push('consent_required');
  await page.getByRole('button', { name: 'Copy my game to Google Drive now' }).click();
  await expect(page.getByTestId('drive-problem')).toContainText('Google Drive was not allowed');
  expect(drive.calls).toHaveLength(1);
  expect(drive.files).toEqual([]);

  await page.getByRole('button', { name: 'Copy my game to Google Drive now' }).click();
  await expect(page.getByTestId('drive-done')).toContainText(/Copied chronicle-backup-\d{4}-\d\d-\d\d\.json/);
  await expect(page.getByTestId('drive-state')).toContainText(/^Last copied on \w{3} \d{1,2} \w{3}, /);
  await expect(page.getByTestId('drive-problem')).toHaveCount(0);
  expect(drive.files).toHaveLength(1);
  const input = drive.files[0]!.input;
  expect(input.title).toMatch(/^chronicle-backup-\d{4}-\d\d-\d\d\.json$/);
  expect(input.contentMimeType).toBe('application/json');
  const file = JSON.parse(String(input.textContent)) as { app: string; tables: Record<string, unknown[]> };
  expect(file.app).toBe('chronicle');
  expect(file.tables.routines?.length).toBeGreaterThan(0);
  await page.screenshot({ path: info.outputPath('backup-drive.png'), fullPage: true });

  await page.goto('/#/more');
  await expect(page.getByRole('link', { name: /Copy to Google Drive/ })).toBeVisible();
  await expect(page.getByTestId('more-row-alert')).toHaveCount(0);
  await context.close();
});
