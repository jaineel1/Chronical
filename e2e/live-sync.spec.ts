import { expect, test, type Page } from '@playwright/test';
import { FakeStore, hostContext, restoreRealGame } from './hostFake';

/**
 * The claude.ai build on a laptop and a phone that are both open at once: what one keeps, the other
 * shows without a reload (the page listens to the save in the Claude account). The tests make their own
 * contexts, so they run once, under the desktop project.
 */

test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop', 'makes its own laptop and phone'));

async function nextSave(store: FakeStore, after: string | undefined) {
  await expect.poll(() => store.manifest()?.gen, { timeout: 20_000 }).not.toBe(after);
}

const routine = (page: Page, name: string) => page.getByTestId('routines').getByRole('checkbox', { name });

async function campfire(page: Page) {
  await page.goto('/#/campfire');
  await expect(page.getByTestId('routines')).toBeVisible();
}

test('a change on one open device appears on the other without a reload', async ({ browser }) => {
  const store = new FakeStore();
  const laptop = await (await hostContext(browser, store, 'laptop')).newPage();
  await restoreRealGame(laptop);
  await nextSave(store, undefined);

  const phone = await (await hostContext(browser, store, 'phone')).newPage();
  await campfire(phone);
  await campfire(laptop);
  await expect(routine(laptop, 'Evening skincare')).not.toBeChecked();
  await expect(routine(phone, 'Evening skincare')).not.toBeChecked();

  // Phone to laptop: the laptop is never reloaded.
  let gen = store.manifest()?.gen;
  await routine(phone, 'Evening skincare').check();
  await nextSave(store, gen);
  await expect(routine(laptop, 'Evening skincare')).toBeChecked({ timeout: 15_000 });

  // And back: the phone is never reloaded either.
  await laptop.waitForTimeout(500);
  gen = store.manifest()?.gen;
  await routine(laptop, 'Sunscreen before leaving').check();
  await nextSave(store, gen);
  await expect(routine(phone, 'Sunscreen before leaving')).toBeChecked({ timeout: 15_000 });
  await expect(routine(phone, 'Evening skincare')).toBeChecked();

  // The digest for pushes is kept beside the save, small, and says what the laptop and phone both hold.
  await expect.poll(() => (store.docs.get('data/users/player-1/digest') as { name?: string } | undefined)?.name, { timeout: 15_000 }).toBe('Jaineel');
  const digest = store.docs.get('data/users/player-1/digest')!;
  expect(JSON.stringify(digest).length).toBeLessThan(3000);
  expect(digest).toMatchObject({ day: expect.any(String), routinesLeft: expect.any(Array), doneToday: expect.any(Number) });

  // A pull alone writes nothing: with no change on either side, the store stays as it is.
  await laptop.waitForTimeout(6000);
  const settled = store.manifest()?.gen;
  const sets = store.sets;
  await laptop.waitForTimeout(6000);
  expect(store.manifest()?.gen).toBe(settled);
  expect(store.sets).toBe(sets);
});
