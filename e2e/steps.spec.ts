import { expect, test } from '@playwright/test';

function installFakeHost() {
  type Opts = { onText?: (e: { text: string; delta: string }) => void; signal?: AbortSignal };
  const calls: string[] = [];
  (window as unknown as { __dockCalls: string[] }).__dockCalls = calls;
  const sample = Object.assign(
    async (input: unknown, opts: Opts = {}) => {
      const messages = Array.isArray(input) ? (input as { role: string; content: string }[]) : [{ role: 'user', content: String(input) }];
      calls.push(messages[0]?.content ?? '');
      const text = 'Paneer and rice fits what is left today.';
      opts.onText?.({ text, delta: text });
      return { text, truncated: false, modelApplied: 'claude-opus-5-5' };
    },
    { limits: async () => ({ tools: { maxCount: 16 } }) },
  );
  const STORE = '__fakeHostStore';
  const docs = (): Record<string, unknown> => JSON.parse(sessionStorage.getItem(STORE) ?? '{}') as Record<string, unknown>;
  const db = {
    doc: (path: string) => ({
      get: async () => {
        const d = docs()[path];
        const copy = d ? (JSON.parse(JSON.stringify(d)) as Record<string, unknown>) : undefined;
        return { exists: !!copy, data: () => copy };
      },
      set: async (data: unknown) => sessionStorage.setItem(STORE, JSON.stringify({ ...docs(), [path]: data })),
      delete: async () => {
        const next = docs();
        delete next[path];
        sessionStorage.setItem(STORE, JSON.stringify(next));
      },
    }),
  };
  const user = { id: async () => 'player-1' };
  (window as unknown as { claude: unknown }).claude = {
    use: async (name: string) => (name === 'sample' ? sample : name === 'db' ? db : name === 'user' ? user : null),
  };
}


test('steps tile: a pasted count fills the ring where the clipboard cannot be read', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: () => Promise.reject(new Error('blocked')), writeText: () => Promise.resolve() } });
  });
  await page.addInitScript(installFakeHost);
  await page.goto('/');
  await page.getByRole('button', { name: /try the demo first/i }).click();
  await expect(page.getByTestId('tile-now')).toBeVisible();
  const tile = page.getByTestId('steps-tile');
  await tile.scrollIntoViewIfNeeded();
  await tile.getByRole('button', { name: /update steps/i }).click({ force: true });
  const box = page.getByTestId('steps-box');
  await expect(box).toBeVisible();
  await box.evaluate((el) => {
    const dt = new DataTransfer();
    dt.setData('text', '4084\n0');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.getByTestId('steps-said')).toHaveText(/Updated from Health|Already up to date/);
  await expect(page.getByTestId('steps-count')).toHaveText('4,084');
  // A second paste of a later count replaces it, never adds.
  await box.evaluate((el) => {
    const dt = new DataTransfer();
    dt.setData('text', 'The steps are 5200');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.getByTestId('steps-count')).toHaveText('5,200');
});
