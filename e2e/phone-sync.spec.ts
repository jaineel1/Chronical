import { devices, expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { FakeStore, hostContext, realGameFile, restoreRealGame, restoreRealGameInVault, sawOnboarding } from './hostFake';

/**
 * The claude.ai build on two devices that share one Claude account: a laptop (1280x800) and a phone
 * (390x844, no dictation, no tts). The store is kept in this test process and both pages reach it
 * through a fake `window.claude`, so what one device saves the other reads.
 *
 * The tests make their own contexts, so they run once, under the desktop project.
 */

const SHOTS = process.env.CHRONICLE_SHOTS ?? '';

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop', 'makes its own laptop and phone'));

/** Wait for the next save to land in the store (a new generation). */
async function nextSave(store: FakeStore, after: string | undefined) {
  await expect.poll(() => store.manifest()?.gen, { timeout: 20_000 }).not.toBe(after);
}

/** The game is on screen: home, not the loading or onboarding screens. */
async function expectInGame(page: Page) {
  await expect.poll(async () => !!(await localProfile(page))?.onboardedAt, { timeout: 20_000 }).toBe(true);
  await expect(page.getByTestId('host-loading')).toHaveCount(0, { timeout: 20_000 });
  await expect(page).toHaveURL(/\/(#\/)?$/);
  await expect(page.getByTestId('host-failed')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Begin the Origin Sheet/ })).toHaveCount(0);
}

/** Today's day key, with the game's 4 AM rollover, in this machine's time zone (the browser's too). */
function today(): string {
  const d = new Date(Date.now() - 4 * 3600_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const routine = (page: Page, name: string) => page.getByTestId('routines').getByRole('checkbox', { name });

async function campfire(page: Page) {
  await page.goto('/#/campfire');
  await expect(page.getByTestId('routines')).toBeVisible();
}

/** What this browser holds, read from its IndexedDB. */
function localProfile(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ demo?: boolean; onboardedAt?: string; displayName?: string } | null>((resolve) => {
        const req = indexedDB.open('chronicle');
        // Never create the database before the app does.
        req.onupgradeneeded = () => req.transaction?.abort();
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('profile')) {
            db.close();
            resolve(null);
            return;
          }
          const get = db.transaction('profile', 'readonly').objectStore('profile').get('me');
          get.onsuccess = () => {
            const p = get.result as { settings?: { demo?: boolean }; onboardedAt?: string; displayName?: string } | undefined;
            resolve(p ? { demo: p.settings?.demo, onboardedAt: p.onboardedAt, displayName: p.displayName } : null);
            db.close();
          };
        };
        req.onerror = () => resolve(null);
      }),
  );
}

test('the game reaches the phone with no taps, and changes travel both ways', async ({ browser }) => {
  const store = new FakeStore();
  const laptop = await (await hostContext(browser, store, 'laptop')).newPage();
  await restoreRealGame(laptop);
  await nextSave(store, undefined);

  // The phone has never held the game. A slow store keeps it on the loading screen, never the onboarding.
  store.getDelay = 1500;
  const phone = await (await hostContext(browser, store, 'phone')).newPage();
  await phone.goto('/');
  await expect(phone.getByTestId('host-loading')).toHaveText('Loading your game from your Claude account');
  await shot(phone, 'phone-01-loading');
  await expectInGame(phone);
  store.getDelay = 0;
  expect(await sawOnboarding(phone)).toEqual({ welcome: false, onboarding: false });
  expect(await localProfile(phone)).toMatchObject({ demo: false, displayName: 'Jaineel' });
  await phone.waitForTimeout(800);
  await shot(phone, 'phone-02-home');

  // Phone to laptop.
  await campfire(phone);
  await shot(phone, 'phone-03-campfire');
  let gen = store.manifest()?.gen;
  await expect(routine(phone, 'Evening skincare')).not.toBeChecked();
  await routine(phone, 'Evening skincare').check();
  await nextSave(store, gen);
  await campfire(laptop);
  await laptop.reload();
  await expect(routine(laptop, 'Evening skincare')).toBeChecked();

  // Laptop to phone.
  gen = store.manifest()?.gen;
  await routine(laptop, 'Sunscreen before leaving').check();
  await nextSave(store, gen);
  await phone.reload();
  await expect(routine(phone, 'Sunscreen before leaving')).toBeChecked();
  await expect(routine(phone, 'Evening skincare')).toBeChecked();

  // Both change different rows before either reloads: both changes survive, on both devices.
  await routine(laptop, 'One line in the journal').check();
  await routine(phone, 'Read 20 pages').check();
  await expect
    .poll(
      () => {
        const logs = store.backup()?.tables.routineLogs ?? [];
        const routines = store.backup()?.tables.routines ?? [];
        const idOf = (name: string) => routines.find((r) => r.name === name)?.id;
        const done = (name: string) => logs.some((l) => l.routineId === idOf(name) && l.date === today() && l.done === true);
        return done('One line in the journal') && done('Read 20 pages');
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  for (const page of [laptop, phone]) {
    await page.reload();
    for (const name of ['Evening skincare', 'Sunscreen before leaving', 'One line in the journal', 'Read 20 pages']) {
      await expect(routine(page, name)).toBeChecked();
    }
  }
});

test('with no save in the store, the phone opens the onboarding as before', async ({ browser }) => {
  const store = new FakeStore();
  const phone = await (await hostContext(browser, store, 'phone')).newPage();
  await phone.goto('/');
  await expect(phone.getByRole('button', { name: /Begin the Origin Sheet/ })).toBeVisible();
  await expect(phone).toHaveURL(/#\/onboarding$/);
});

test('a store that does not answer: the phone says so, and Try again brings the game', async ({ browser }) => {
  const store = new FakeStore();
  const laptop = await (await hostContext(browser, store, 'laptop')).newPage();
  await restoreRealGame(laptop);
  await nextSave(store, undefined);

  store.hang = true;
  const phone = await (await hostContext(browser, store, 'phone')).newPage();
  await phone.goto('/');
  await expect(phone.getByTestId('host-loading')).toBeVisible();
  // Ten seconds without an answer.
  await expect(phone.getByTestId('host-failed')).toBeVisible({ timeout: 15_000 });
  await expect(phone.getByTestId('host-failed')).toContainText('has not answered in 10 seconds');
  await shot(phone, 'phone-04-not-answering');
  store.hang = false;
  await phone.getByTestId('host-retry').click();
  await expectInGame(phone);
  expect(await sawOnboarding(phone)).toEqual({ welcome: false, onboarding: false });
});

test('a store that answers late: the failure gives way to the game by itself', async ({ browser }) => {
  const store = new FakeStore();
  const laptop = await (await hostContext(browser, store, 'laptop')).newPage();
  await restoreRealGame(laptop);
  await nextSave(store, undefined);

  store.useDelay = 13_000;
  const phone = await (await hostContext(browser, store, 'phone')).newPage();
  await phone.goto('/');
  await expect(phone.getByTestId('host-failed')).toBeVisible({ timeout: 15_000 });
  await expectInGame(phone);
  expect(await sawOnboarding(phone)).toEqual({ welcome: false, onboarding: false });
});

test('a store that fails: the phone says so, and Try again brings the game', async ({ browser }) => {
  const store = new FakeStore();
  const laptop = await (await hostContext(browser, store, 'laptop')).newPage();
  await restoreRealGame(laptop);
  await nextSave(store, undefined);

  store.failGet = true;
  const phone = await (await hostContext(browser, store, 'phone')).newPage();
  await phone.goto('/');
  await expect(phone.getByTestId('host-failed')).toContainText('The store is not answering.');
  await expect(phone.getByTestId('host-failed')).toContainText('Nothing was changed');
  store.failGet = false;
  const reads = store.gets;
  await phone.getByTestId('host-retry').click();
  await expectInGame(phone);
  expect(store.gets).toBeGreaterThan(reads);
  expect(await sawOnboarding(phone)).toEqual({ welcome: false, onboarding: false });
});

test('a demo on the phone gives way to the real game the laptop saved', async ({ browser }) => {
  const store = new FakeStore();
  // The phone tried the demo first; it is saved to the store as a demo.
  const phone = await (await hostContext(browser, store, 'phone')).newPage();
  await phone.goto('/');
  await phone.getByRole('button', { name: /try the demo first/i }).click();
  await expect(phone).toHaveURL(/#\/$/);
  await expect.poll(() => store.backup()?.tables.profile?.[0]?.settings, { timeout: 30_000 }).toMatchObject({ demo: true });

  // The phone is closed (an open phone would now take the real game live, without reopening).
  await phone.goto('about:blank');
  // The laptop opens with the demo from the store, and brings in the real game over it.
  const laptop = await (await hostContext(browser, store, 'laptop')).newPage();
  await laptop.goto('/');
  await expectInGame(laptop);
  expect(await localProfile(laptop)).toMatchObject({ demo: true });
  await restoreRealGameInVault(laptop);
  await expect.poll(() => store.backup()?.tables.profile?.[0]?.settings, { timeout: 30_000 }).toMatchObject({ demo: false });

  // The phone reopens: the loading screen, then the real game. The demo is not shown on the way.
  store.getDelay = 1500;
  await phone.goto('/');
  await expect(phone.getByTestId('host-loading')).toBeVisible();
  await expectInGame(phone);
  expect(await localProfile(phone)).toMatchObject({ demo: false, displayName: 'Jaineel' });
  expect(await sawOnboarding(phone)).toEqual({ welcome: false, onboarding: false });
});

test('a half-done onboarding on the phone gives way to the real game', async ({ browser }) => {
  const store = new FakeStore();
  const laptop = await (await hostContext(browser, store, 'laptop')).newPage();
  await restoreRealGame(laptop);
  await nextSave(store, undefined);

  // The store did not answer once, the player went on without it and began the Origin Sheet.
  store.hang = true;
  const phone = await (await hostContext(browser, store, 'phone')).newPage();
  await phone.goto('/');
  await expect(phone.getByTestId('host-failed')).toBeVisible({ timeout: 15_000 });
  await phone.getByTestId('host-skip').click();
  await phone.getByTestId('welcome-name').fill('Jai');
  await phone.getByRole('button', { name: /Begin the Origin Sheet/ }).click();
  await expect(phone).toHaveURL(/#\/onboarding\/part\/1/);
  await expect.poll(() => localProfile(phone)).toMatchObject({ displayName: 'Jai' });

  // Reopened at the same address with the store answering: the real game, not the sheet.
  store.hang = false;
  store.getDelay = 1000;
  await phone.reload();
  await expect(phone.getByTestId('host-loading')).toBeVisible();
  await expectInGame(phone);
  expect(await localProfile(phone)).toMatchObject({ demo: false, displayName: 'Jaineel' });
});

/** Vault, Data, Copy backup: the text from the clipboard, or from the box shown when the clipboard refused. */
async function copyBackup(page: Page): Promise<string> {
  await page.goto('/#/vault/data');
  await page.getByTestId('copy-backup').click();
  const out = page.getByTestId('backup-text-out');
  await expect(page.getByText(/^Copied\. The backup is on the clipboard\. The API key is not in it\.$/).or(out)).toBeVisible();
  if (await out.count()) return out.inputValue();
  return page.evaluate(() => navigator.clipboard.readText());
}

test('two different games: the phone takes the save in the Claude account, in two steps', async ({ browser }) => {
  const store = new FakeStore();
  const laptop = await (await hostContext(browser, store, 'laptop')).newPage();
  await restoreRealGame(laptop);
  await nextSave(store, undefined);
  const gen = store.manifest()?.gen;

  // The phone ends up with another real game while the store was out of reach.
  store.hang = true;
  const phone = await (await hostContext(browser, store, 'phone')).newPage();
  await phone.goto('/');
  await expect(phone.getByTestId('host-failed')).toBeVisible({ timeout: 15_000 });
  await phone.getByTestId('host-skip').click();
  await phone.getByTestId('welcome-paste-open').click();
  await phone.getByTestId('welcome-paste-text').fill(realGameFile('Other').toString());
  await phone.getByTestId('welcome-paste-use').click();
  await expectInGame(phone);
  expect(await localProfile(phone)).toMatchObject({ displayName: 'Other' });

  // A restore asks the next save to write over the store; a game played here would not. Drop that
  // request, so the phone holds a game of its own, as if it had been played here all along.
  await phone.evaluate(() => localStorage.removeItem('chronicle.host.push'));
  // With the store back, the save stops: two different games.
  store.hang = false;
  await phone.reload();
  await phone.goto('/#/vault/data');
  await expect(phone.getByTestId('host-blocked')).toContainText('two different games', { timeout: 20_000 });
  await shot(phone, 'phone-05-two-games');
  await phone.getByTestId('use-store-game').click();
  await expect(phone.getByTestId('use-store-confirm')).toBeVisible();
  expect(await localProfile(phone)).toMatchObject({ displayName: 'Other' });
  await shot(phone, 'phone-06-two-games-confirm');
  await phone.getByTestId('use-store-confirm').getByRole('button', { name: 'Use the save in my Claude account' }).click();
  await expect(phone.getByText(/^This browser now holds the game in your Claude account/)).toBeVisible();
  expect(await localProfile(phone)).toMatchObject({ displayName: 'Jaineel', demo: false });
  await expect(phone.getByTestId('host-blocked')).toHaveCount(0);
  // The store was not written, and the phone saves normally from now on.
  expect(store.manifest()?.gen).toBe(gen);
  await campfire(phone);
  await routine(phone, 'Evening skincare').check();
  await nextSave(store, gen);
  await campfire(laptop);
  await laptop.reload();
  await expect(routine(laptop, 'Evening skincare')).toBeChecked();
});

test('copy and paste carries the game between the page in Claude and the standalone app', async ({ browser }) => {
  const store = new FakeStore();
  const hosted = await hostContext(browser, store, 'laptop');
  await hosted.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined);
  const laptop = await hosted.newPage();
  await restoreRealGame(laptop);
  await nextSave(store, undefined);
  const text = await copyBackup(laptop);
  expect(JSON.parse(text)).toMatchObject({ app: 'chronicle', version: 1 });

  // The standalone app on a phone (no window.claude): the welcome screen takes the pasted text.
  const iphone = devices['iPhone 13'];
  const standalone = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: iphone.userAgent, isMobile: true, hasTouch: true });
  await standalone.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined);
  const app = await standalone.newPage();
  await app.goto('/');
  await app.getByTestId('welcome-paste-open').click();
  await app.getByTestId('welcome-paste-text').fill('{"app":"chronicle"');
  await app.getByTestId('welcome-paste-use').click();
  await expect(app.getByText(/not a whole backup/)).toBeVisible();
  await app.getByTestId('welcome-paste-text').fill(text);
  await app.getByTestId('welcome-paste-use').click();
  await expect(app).toHaveURL(/#\/$/);
  expect(await localProfile(app)).toMatchObject({ displayName: 'Jaineel', demo: false });

  // A change in the standalone app, carried back to the page in Claude with Paste a backup.
  await campfire(app);
  await routine(app, 'Phone-free evening').check();
  const back = await copyBackup(app);
  await laptop.goto('/#/vault/data');
  await laptop.getByTestId('paste-backup-open').click();
  await laptop.getByTestId('paste-backup-text').fill(back);
  await laptop.getByTestId('paste-backup-use').click();
  // The same warning and two steps as a file.
  const confirm = laptop.getByTestId('import-confirm');
  await expect(confirm).toContainText('Replace everything on this device with the pasted backup');
  await expect(confirm).toContainText('here and in your Claude save');
  const gen = store.manifest()?.gen;
  await confirm.getByRole('button', { name: 'Replace everything' }).click();
  await expect(laptop.getByText(/^Restored \d/)).toBeVisible();
  await nextSave(store, gen);
  await campfire(laptop);
  await expect(routine(laptop, 'Phone-free evening')).toBeChecked();
  const routines = store.backup()?.tables.routines ?? [];
  const id = routines.find((r) => r.name === 'Phone-free evening')?.id;
  expect((store.backup()?.tables.routineLogs ?? []).some((l) => l.routineId === id && l.date === today() && l.done === true)).toBe(true);
});
