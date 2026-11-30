import { expect, test } from '@playwright/test';

/**
 * Apple Health in any build: on /health a pasted Health line becomes today's numbers with no model call;
 * the same line again doubles nothing; a weight he typed (the demo's yesterday) is not written over.
 */
test('a Health line pasted on /health is filed once, and a typed weight stays', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /try the demo/i }).click();
  await expect(page.locator('header')).toContainText(/Day 23/);
  await page.goto('/#/health');
  await expect(page.getByTestId('health-days')).toBeVisible();

  const line = 'health steps=11352 sleep=6.5 active=520 resting=58 workout=62 distance=7.2';
  const input = page.getByTestId('health-input');
  await input.fill(line);
  await page.getByTestId('health-file').click();
  await expect(page.getByTestId('health-kept')).toContainText('steps 11,352');

  const todayRow = page.locator('[data-testid="health-day"]').first();
  await expect(todayRow).toContainText('Today');
  await expect(todayRow).toContainText('from Health');
  await expect(todayRow).toContainText('11,352 steps');
  await expect(todayRow).toContainText('Resting heart rate 58 bpm');
  const rowsBefore = await page.getByTestId('health-day').count();
  const todayText = await todayRow.textContent();

  // The same line again: nothing new, nothing doubled.
  await input.fill(line);
  await page.getByTestId('health-file').click();
  await expect(page.getByTestId('health-kept')).toContainText('Nothing new');
  await expect(page.getByTestId('health-day')).toHaveCount(rowsBefore);
  await expect(todayRow).toHaveText(todayText ?? '');
  await expect(todayRow.getByTestId('health-v-steps')).toHaveCount(1);

  // Yesterday's weight was typed in the demo (72.4): Health's 70.1 is refused, its steps are kept.
  await input.fill('health yesterday weight=70.1 steps=9000');
  await page.getByTestId('health-file').click();
  await expect(page.getByTestId('health-refused')).toContainText('kept yours');
  const yesterday = page.locator('[data-testid="health-day"]').nth(1);
  await expect(yesterday).toContainText('Yesterday');
  await expect(yesterday).toContainText('9,000 steps');
  await expect(yesterday.getByTestId('health-v-weight')).toHaveText('Weight 72.4 kg (yours)');

  // Reachable from More.
  await page.goto('/#/more');
  await page.getByRole('link', { name: /Apple Health/ }).click();
  await expect(page).toHaveURL(/#\/health/);
});
