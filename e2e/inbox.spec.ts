import { expect, test } from '@playwright/test';
import { FakeStore, hostContext, restoreRealGame } from './hostFake';

/**
 * The inbox: Claude in another conversation writes a line straight into the player's store, and an
 * open page keeps it as a jot in the talk and deletes the document. With two devices open, the line
 * is kept once.
 */

test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop', 'makes its own laptop and phone'));

const INBOX = 'data/users/player-1/inbox/items';

test('a line written into the store from outside becomes one jot in the talk, and leaves the inbox', async ({ browser }) => {
  const store = new FakeStore();
  const laptop = await (await hostContext(browser, store, 'laptop')).newPage();
  await restoreRealGame(laptop);
  await expect.poll(() => store.manifest()?.gen, { timeout: 20_000 }).toBeTruthy();
  const phone = await (await hostContext(browser, store, 'phone')).newPage();
  await phone.goto('/');
  await expect(phone.getByTestId('host-loading')).toHaveCount(0, { timeout: 20_000 });

  // Claude in another conversation writes two lines and one broken document straight into the store.
  store.put(`${INBOX}/early`, { text: 'remind me to call Kavan', at: '2026-11-26T09:00:00.000Z', from: 'siri' });
  store.put(`${INBOX}/later`, { text: 'gym at 7 tomorrow', at: '2026-11-26T10:00:00.000Z', from: 'chat' });
  store.put(`${INBOX}/broken`, { at: '2026-11-26T10:30:00.000Z' });

  // The console's own handler keeps each line as a jot; all three documents leave the inbox.
  await expect.poll(() => store.inCollection(INBOX), { timeout: 20_000 }).toEqual([]);

  // Two devices were open: each line is in the talk exactly once, also after they have met again.
  await expect(laptop.getByText('remind me to call Kavan', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  await expect(laptop.getByText('gym at 7 tomorrow', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  await laptop.waitForTimeout(6000);
  await expect(laptop.getByText('remind me to call Kavan', { exact: true })).toHaveCount(1);
  await expect(laptop.getByText('gym at 7 tomorrow', { exact: true })).toHaveCount(1);
});
