import { expect, test, type Page } from '@playwright/test';

/**
 * The conversation core: a proposal that waits for a yes survives a reload, and lines kept with Jot
 * reach Claude with the next real line. A small fake host: `sample` proposes two routines for "two
 * routines", applies them for "yes", and otherwise says "Noted."; every call's messages are recorded.
 * The save lives in this tab's sessionStorage, so a reload finds it again.
 */

declare global {
  interface Window {
    __core: { calls: { role: string; content: string }[][] };
  }
}

function installHost() {
  const h: Window['__core'] = { calls: [] };
  window.__core = h;
  type Tool = { name: string; execute: (input: Record<string, unknown>) => unknown };
  const sample = Object.assign(
    async (input: unknown, opts: { tools?: Tool[] } = {}) => {
      const messages = input as { role: string; content: string }[];
      h.calls.push(messages);
      const last = (messages.at(-1)?.content ?? '').split('The conversation starts here.').at(-1)!.trim().toLowerCase();
      const tool = (name: string) => opts.tools?.find((t) => t.name === name);
      let text = 'Noted.';
      if (last.includes('two routines')) {
        await tool('propose')?.execute({
          changes: [
            { kind: 'add_routine', name: 'Stretch 10 minutes', pillar: 'Body', weight: 2 },
            { kind: 'add_routine', name: 'Journal 5 lines', pillar: 'Mind', weight: 1 },
          ],
        });
        text = 'Two routines are ready. Say yes and both are in.';
      } else if (last === 'yes') {
        await tool('decide')?.execute({ yes: true });
        text = 'Both are in.';
      }
      return { text, truncated: false, modelApplied: 'claude-opus-5-5' };
    },
    { limits: async () => ({ tools: { maxCount: 16 } }) },
  );
  const STORE = '__coreStore';
  const docs = (): Record<string, unknown> => JSON.parse(sessionStorage.getItem(STORE) ?? '{}') as Record<string, unknown>;
  const keep = (next: Record<string, unknown>) => sessionStorage.setItem(STORE, JSON.stringify(next));
  const db = {
    doc: (path: string) => ({
      get: async () => {
        const d = docs()[path];
        return { exists: d !== undefined, data: () => (d === undefined ? undefined : JSON.parse(JSON.stringify(d))) };
      },
      set: async (data: unknown) => keep({ ...docs(), [path]: data }),
      delete: async () => {
        const next = docs();
        delete next[path];
        keep(next);
      },
    }),
  };
  (window as unknown as { claude: unknown }).claude = {
    use: async (name: string) => (name === 'sample' ? sample : name === 'db' ? db : name === 'user' ? { id: async () => 'player-1' } : null),
  };
}

async function startDemo(page: Page) {
  await page.goto('/');
  await expect(page).toHaveURL(/#\/onboarding/);
  await page.getByRole('button', { name: /try the demo first/i }).click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.getByTestId('tiles')).toBeVisible();
  // Let the seed and the first save round settle before anything is said.
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.getByTestId('tile-now')).toBeVisible();
}

async function openTalk(page: Page, phone: boolean) {
  if (phone && !(await page.getByTestId('talk-sheet').isVisible())) await page.getByTestId('talk-pill').click();
  await expect(page.getByTestId('conversation')).toBeVisible();
}

async function say(page: Page, text: string) {
  await page.getByTestId('voice-text').fill(text);
  await page.getByTestId('voice-send').click();
}

test.describe('conversation core', () => {
  test('a proposal survives a reload and a yes after it applies it', async ({ page }, info) => {
    const phone = info.project.name === 'phone';
    await page.addInitScript(installHost);
    await startDemo(page);
    await openTalk(page, phone);
    await say(page, 'add two routines for me');
    const pending = page.getByTestId('pending');
    await expect(pending.getByTestId('pending-row')).toHaveCount(2);

    await page.reload();
    await expect(page.getByTestId('tile-now')).toBeVisible();
    await openTalk(page, phone);
    await expect(page.getByTestId('pending').getByTestId('pending-row')).toHaveCount(2);
    await expect(page.getByTestId('pending')).toContainText('Add the routine "Stretch 10 minutes"');

    await say(page, 'yes');
    await expect(page.getByTestId('claude-line').last()).toContainText('Both are in.');
    await expect(page.getByTestId('pending')).toHaveCount(0);
    await expect(page.getByTestId('kept').last()).toContainText('Stretch 10 minutes');
  });

  test('jot two lines, see 2 to file, then one message carries all three and the count clears', async ({ page }, info) => {
    const phone = info.project.name === 'phone';
    await page.addInitScript(installHost);
    await startDemo(page);
    await openTalk(page, phone);

    const box = page.getByTestId('voice-text');
    await expect(page.getByTestId('voice-jot')).toHaveCount(0);
    await box.fill('lunch 2 roti dal');
    await page.getByTestId('voice-jot').click();
    await expect(page.getByTestId('jot-notice')).toHaveText('Kept. Claude files it next time you talk.');
    await box.fill('bench 70 6 6 5');
    await box.press('Control+j');
    await expect(page.locator('[data-jot="true"]')).toHaveCount(2);
    await expect(page.getByTestId('to-file-count')).toHaveText('2 to file');
    await expect(page.getByTestId('file-now')).toBeVisible();
    expect(await page.evaluate(() => window.__core.calls.length)).toBe(0);

    if (phone) {
      await page.getByTestId('conversation-close').click();
      await expect(page.getByTestId('talk-pill')).toContainText('2 to file');
      await openTalk(page, phone);
    }

    await say(page, 'how is my week');
    await expect(page.getByTestId('claude-line').last()).toContainText('Noted.');
    const last = await page.evaluate(() => window.__core.calls.at(-1)!.at(-1)!.content);
    expect(last).toContain('[jotted] lunch 2 roti dal');
    expect(last).toContain('[jotted] bench 70 6 6 5');
    expect(last).toContain('how is my week');
    await expect(page.getByTestId('to-file')).toHaveCount(0);
  });
});
