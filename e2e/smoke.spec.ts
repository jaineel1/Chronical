import { expect, test, type Page } from '@playwright/test';

/** The five places in the bar (phone) or the rail (desktop): whichever is showing. */
function mainNav(page: Page) {
  return page.locator('nav[aria-label="Main"]:visible');
}

test.describe('smoke', () => {
  test('fresh install lands on onboarding; demo opens the Morning screen', async ({ page }, testInfo) => {
    await page.goto('/');
    await expect(page).toHaveURL(/#\/onboarding/);
    await expect(page.getByText('What should the game call you?')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('onboarding.png'), fullPage: true });

    await page.getByRole('button', { name: /try the demo/i }).click();
    await expect(page).toHaveURL(/#\/$/);
    // The shell's top bar shows the day number from the seeded profile.
    await expect(page.locator('header')).toContainText(/Day 23/);
    await page.screenshot({ path: testInfo.outputPath('morning.png'), fullPage: true });

    // Five places; Home is current at home.
    const nav = mainNav(page);
    await expect(nav.getByRole('link')).toHaveText(['Home', 'Day', 'Journey', 'Brain', 'More']);
    await expect(nav.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');

    // Each place through the navigation, then every screen of it through its row of siblings.
    const rows: [string, string, string[]][] = [
      ['Day', 'Day', ['Now', 'Coming up', 'Food', 'Feelings', 'Campfire', 'Brief', 'To-do', 'Week']],
      ['Journey', 'Journey', ['Path', 'Goals', 'Map', 'Trackers', 'You', 'Progress', 'Study', 'Cut', 'Work']],
      ['Brain', 'Brain', ["Claude's read", 'Notebook', 'Cards', 'People', 'Mind web']],
    ];
    for (const [item, label, chips] of rows) {
      await mainNav(page).getByRole('link', { name: item }).click();
      await expect(mainNav(page).getByRole('link', { name: item })).toHaveAttribute('aria-current', 'page');
      // Exact: the Journey screen has its own small nav, "Journey view" (Ahead, So far).
      const strip = page.getByRole('navigation', { name: label, exact: true });
      await expect(strip.getByRole('link')).toHaveText(chips);
      for (const chip of chips) {
        await strip.getByRole('link', { name: chip, exact: true }).click();
        await expect(strip.getByRole('link', { name: chip, exact: true })).toHaveAttribute('aria-current', 'page');
        await expect(page.locator('header')).toBeVisible();
        await expect(mainNav(page).getByRole('link', { name: item })).toHaveAttribute('aria-current', 'page');
        await page.screenshot({ path: testInfo.outputPath(`${label}-${chip.replace(/\W+/g, '-')}.png`), fullPage: true });
      }
    }

    // More lists everything else; the Vault is one tap away.
    await mainNav(page).getByRole('link', { name: 'More' }).click();
    await expect(page.getByTestId('more-your-data')).toBeVisible();
    await page.getByTestId('more-your-data').getByRole('link', { name: /^Vault/ }).click();
    await expect(page).toHaveURL(/#\/vault$/);
    await expect(mainNav(page).getByRole('link', { name: 'More' })).toHaveAttribute('aria-current', 'page');

    // Every main route still renders inside the shell without throwing.
    for (const route of ['map', 'campfire', 'you', 'people', 'vault', 'more', 'read', 'upcoming', 'trackers', 'notebook', 'cards']) {
      await page.goto(`/#/${route}`);
      await expect(page.locator('header')).toBeVisible();
    }
  });
});
