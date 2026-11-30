import { expect, test, type Page } from '@playwright/test';
import { FakeCalendarHost, FakeStore, hostContext, withCalendar } from './hostFake';

/**
 * Google Calendar, in the claude.ai build: turn sending on in the demo, see today's plan arrive in the
 * (fake) calendar, change a block and see one update and no twin, turn it off and take what is to come away.
 */

async function startDemo(page: Page) {
  await page.goto('/');
  await expect(page).toHaveURL(/#\/onboarding/);
  await page.getByRole('button', { name: /try the demo first/i }).click();
  await expect(page).toHaveURL(/#\/$/);
  // The seed writes in several steps: wait until the last rows are in.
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
}

/** Write today's plan straight into the game (as Claude's plan tool would), then reload so a pass runs on open. */
async function setTodayPlan(page: Page, blocks: { id: string; start: string; end: string; text: string }[]) {
  await page.evaluate(
    (plan) =>
      new Promise<void>((resolve, reject) => {
        const now = new Date();
        const day = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
        if (now.getHours() < 4) day.setDate(day.getDate() - 1);
        const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
        const req = indexedDB.open('chronicle');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('dayLogs', 'readwrite');
          const store = tx.objectStore('dayLogs');
          const get = store.index('date').get(key);
          get.onsuccess = () => {
            const stamp = new Date().toISOString();
            const row = get.result ?? {
              id: `e2e-${key}`, date: key, createdAt: stamp, urgesResisted: 0, scrollSessions: 0, affirmations: [], quests: [], stats: [], warnings: [], insights: [],
            };
            store.put({ ...row, plan, updatedAt: stamp });
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    blocks,
  );
}

/** Two half-hour blocks of today's game day that are still to come, or null in the hour before the rollover. */
function laterToday(): [string, string, string] | null {
  const h = new Date().getHours();
  const hh = (n: number) => String(n).padStart(2, '0');
  if (h >= 4 && h <= 21) return [`${hh(h + 1)}:00`, `${hh(h + 1)}:30`, `${hh(h + 2)}:00`];
  if (h >= 22) return ['01:00', '01:30', '02:00'];
  if (h <= 2) return ['03:00', '03:30', '04:00'];
  return null;
}

test('sends the plan to Google Calendar, updates a changed block once, and takes it away on turning off', async ({ browser }, info) => {
  const t = laterToday();
  test.skip(!t, 'no room left in the game day before the 4 AM rollover');
  const [a, b, c] = t!;
  const store = new FakeStore();
  const cal = new FakeCalendarHost();
  const context = await hostContext(browser, store, info.project.name === 'phone' ? 'phone' : 'laptop');
  await withCalendar(context, cal);
  const page = await context.newPage();
  await startDemo(page);
  await setTodayPlan(page, [
    { id: 'e2e-a', start: a, end: b, text: 'Plan tomorrow' },
    { id: 'e2e-b', start: b, end: c, text: 'Read 20 pages' },
  ]);

  await page.goto('/#/calendar');
  await expect(page.getByTestId('calendar-alerts')).toContainText("Google Calendar's own notifications");
  // Nothing is called before his click.
  expect(cal.calls).toEqual([]);
  await page.getByRole('button', { name: 'Send my schedule to Google Calendar' }).click();
  await expect(page.getByTestId('calendar-where')).toContainText('him@example.com');
  await expect(page.getByTestId('calendar-last')).toContainText(/\d+ new/);
  expect(cal.calls[0]?.tool).toBe('list_calendars');
  const planned = () => cal.marked().filter((e) => e.key.includes(':e2e-'));
  await expect.poll(() => planned().map((e) => e.summary).sort()).toEqual(['Plan tomorrow', 'Read 20 pages']);
  expect(planned()[0]?.reminders.overrides).toEqual([{ method: 'popup', minutes: 10 }]);
  await page.screenshot({ path: info.outputPath('calendar-on.png'), fullPage: true });

  // Every key once: nothing doubled.
  const keys = () => cal.marked().map((e) => e.key);
  expect(new Set(keys()).size).toBe(keys().length);

  const updatesBefore = cal.count('update_event');
  const createsBefore = cal.count('create_event');
  await setTodayPlan(page, [
    { id: 'e2e-a', start: a, end: b, text: 'Plan tomorrow' },
    { id: 'e2e-b', start: b, end: c, text: 'Read 30 pages' },
  ]);
  await page.reload();
  await expect.poll(() => planned().map((e) => e.summary).sort(), { timeout: 20_000 }).toEqual(['Plan tomorrow', 'Read 30 pages']);
  expect(cal.count('update_event') - updatesBefore).toBe(1);
  expect(cal.count('create_event')).toBe(createsBefore);
  expect(new Set(keys()).size).toBe(keys().length);

  await page.getByTestId('calendar-off').click();
  await page.getByTestId('calendar-remove').check();
  await page.getByTestId('calendar-off-confirm').click();
  await expect(page.getByTestId('calendar-note')).toContainText('still to come removed');
  expect(planned()).toEqual([]);
  await expect(page.getByRole('button', { name: 'Send my schedule to Google Calendar' })).toBeVisible();
  await context.close();
});
