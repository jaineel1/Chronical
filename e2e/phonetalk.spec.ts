import { expect, test, type Page } from '@playwright/test';

/**
 * Talking on the phone: the host gives the page no dictation and no voice (as in the Claude iPhone app),
 * so the mic button starts keyboard-mic talk. Typing stands in for the keyboard's dictation key: a line
 * that stops changing is sent without a tap on Send.
 */

declare global {
  interface Window {
    __phone: { calls: { role: string; content: string }[][] };
  }
}

function installHost() {
  // This phone has no speech recognition either (the browser's own path is e2e/webspeech.spec.ts).
  for (const k of ['SpeechRecognition', 'webkitSpeechRecognition']) Object.defineProperty(window, k, { value: undefined, configurable: true });
  const h: Window['__phone'] = { calls: [] };
  window.__phone = h;
  const sample = Object.assign(
    async (input: unknown) => {
      h.calls.push(input as { role: string; content: string }[]);
      return { text: 'Noted.', truncated: false, modelApplied: 'claude-opus-5-5' };
    },
    { limits: async () => ({ tools: { maxCount: 16 } }) },
  );
  const STORE = '__phoneStore';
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
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.getByTestId('tile-now')).toBeVisible();
}

test.describe('talking on the phone', () => {
  test('tap the mic, say a line, and it is sent after a pause without tapping Send', async ({ page }, info) => {
    test.skip(info.project.name !== 'phone', 'the phone has no dictation from the host');
    await page.addInitScript(installHost);
    await startDemo(page);
    await page.getByTestId('talk-pill').click();
    await expect(page.getByTestId('conversation')).toBeVisible();
    await expect(page.getByTestId('speak')).toHaveCount(0);

    await page.getByTestId('talk-mic').click();
    await expect(page.getByTestId('keyboard-talk')).toContainText('Tap the mic on your keyboard and talk. It sends when you stop.');
    const box = page.getByTestId('voice-text');
    await expect(box).toBeFocused();
    await box.pressSequentially('slept seven hours', { delay: 40 });
    await expect(page.getByTestId('you-line').last()).toHaveText('slept seven hours', { timeout: 5000 });
    await expect(page.getByTestId('claude-line').last()).toContainText('Noted.');
    await expect(box).toHaveValue('');
    await expect.poll(() => page.evaluate(() => window.__phone.calls.at(-1)?.at(-1)?.content ?? '')).toContain('slept seven hours');
    // Still on: the next line goes the same way.
    await expect(page.getByTestId('keyboard-talk')).toBeVisible();
    await box.pressSequentially('and did the gym', { delay: 40 });
    await expect(page.getByTestId('you-line').last()).toHaveText('and did the gym', { timeout: 5000 });
    await expect.poll(() => page.evaluate(() => window.__phone.calls.length)).toBe(2);

    await page.getByTestId('keyboard-talk-stop').click();
    await expect(page.getByTestId('keyboard-talk')).toHaveCount(0);
  });

  test('More leads to the Siri card, whose text carries the player id', async ({ page }) => {
    await page.addInitScript(installHost);
    await startDemo(page);
    await page.goto('/#/more');
    await page.getByRole('link', { name: /Talk from anywhere/ }).click();
    await expect(page).toHaveURL(/#\/siri$/);
    await expect(page.getByTestId('siri-steps').getByRole('listitem')).toHaveCount(4);
    await expect(page.getByTestId('siri-paste')).toContainText('data/users/player-1/inbox/items/');
    await expect(page.getByTestId('siri-paste')).toContainText('6ad6864b-de31-4590-80cd-ebb344aa6cbe');
    await expect(page.getByTestId('siri-copy')).toBeVisible();
    expect(await page.evaluate(() => window.__phone.calls.length)).toBe(0);
  });
});
