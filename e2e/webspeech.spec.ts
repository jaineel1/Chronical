import { expect, test, type Page } from '@playwright/test';

/**
 * The browser's own speech recognition where the host gives no dictation (the Claude iPhone app, iPhone
 * Safari): a fake `webkitSpeechRecognition` stands in for Safari's. One tap opens the microphone, a final
 * phrase is sent as a line after the pause, and a refused start falls back to keyboard talk.
 */

declare global {
  interface Window {
    __wsHost: { calls: { role: string; content: string }[][] };
    __rec: { refuse: boolean; made: number; say(text: string): void };
  }
}

function installRecognition(refuse: boolean) {
  type Ev = { error?: string };
  const live: FakeRecognition[] = [];
  const rec = {
    refuse,
    made: 0,
    say(text: string) {
      const r = live.at(-1);
      r?.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: true })] });
    },
  };
  window.__rec = rec;
  class FakeRecognition {
    continuous = false;
    interimResults = false;
    lang = '';
    onstart: ((e: unknown) => void) | null = null;
    onresult: ((e: unknown) => void) | null = null;
    onerror: ((e: Ev) => void) | null = null;
    onend: ((e: unknown) => void) | null = null;
    constructor() {
      rec.made++;
      live.push(this);
    }
    start() {
      setTimeout(() => {
        if (rec.refuse) {
          this.onerror?.({ error: 'not-allowed' });
          this.onend?.({});
        } else this.onstart?.({});
      }, 50);
    }
    stop() {
      setTimeout(() => this.onend?.({}), 20);
    }
    abort() {
      setTimeout(() => this.onend?.({}), 0);
    }
  }
  Object.defineProperty(window, 'SpeechRecognition', { value: undefined, configurable: true });
  Object.defineProperty(window, 'webkitSpeechRecognition', { value: FakeRecognition, configurable: true });
}

function installHost() {
  const h: Window['__wsHost'] = { calls: [] };
  window.__wsHost = h;
  const sample = Object.assign(
    async (input: unknown) => {
      h.calls.push(input as { role: string; content: string }[]);
      return { text: 'Noted.', truncated: false, modelApplied: 'claude-opus-5-5' };
    },
    { limits: async () => ({ tools: { maxCount: 16 } }) },
  );
  const STORE = '__wsHostStore';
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

test.describe('the browser microphone on a phone', () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== 'phone', 'the phone has no dictation from the host'));

  test('one tap listens, and a final phrase is sent as a line', async ({ page }) => {
    await page.addInitScript(installRecognition, false);
    await page.addInitScript(installHost);
    await startDemo(page);
    await page.getByTestId('talk-pill').click();
    await expect(page.getByTestId('conversation')).toBeVisible();
    await expect(page.getByTestId('talk-mic')).toHaveCount(0);
    const mic = page.getByTestId('speak');
    await expect(mic).toBeVisible();
    await mic.click();
    await expect(mic).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => page.evaluate(() => window.__rec.made)).toBe(1);
    await page.waitForTimeout(200);
    await page.evaluate(() => window.__rec.say('slept seven hours'));
    await expect(page.getByTestId('you-line').last()).toHaveText('slept seven hours', { timeout: 8000 });
    await expect(page.getByTestId('claude-line').last()).toContainText('Noted.');
    await expect.poll(() => page.evaluate(() => window.__wsHost.calls.at(-1)?.at(-1)?.content ?? '')).toContain('slept seven hours');
    // Still a conversation: the microphone stays open for the next thing.
    await expect(mic).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('voice-note')).toHaveCount(0);
  });

  test('a refused start falls back to keyboard talk', async ({ page }) => {
    await page.addInitScript(installRecognition, true);
    await page.addInitScript(installHost);
    await startDemo(page);
    await page.getByTestId('talk-pill').click();
    await page.getByTestId('speak').click();
    await expect(page.getByTestId('voice-note')).toHaveText(
      "The microphone did not start here. Tap the mic again to talk with your keyboard's microphone.",
      { timeout: 5000 },
    );
    await expect(page.getByTestId('speak')).toHaveCount(0);
    await page.getByTestId('talk-mic').click();
    await expect(page.getByTestId('voice-text')).toBeFocused();
    await expect(page.getByTestId('keyboard-talk')).toBeVisible();
    expect(await page.evaluate(() => window.__rec.made)).toBe(1);
  });
});
