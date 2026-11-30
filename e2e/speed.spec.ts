import { expect, test, type Page } from '@playwright/test';

/**
 * Speed (round 8): a line to log is answered at the fast pace (the default tier, light thinking) in one round (the reply streams first, the
 * page ends the answer when the log call comes back clean), "Think deeper" asks again at Opus, the Speed
 * and Voice speed controls, and the Speed check screen. A small fake host: `sample` records the options of
 * every call; for "slept" it streams a sentence, calls `log`, then waits as a second round would.
 */

declare global {
  interface Window {
    __speed: { calls: { tier?: string; model?: string; effort?: string; last: string; tools: number }[]; aborted: number; finished: number };
  }
}

function installFakeHost() {
  const h: Window['__speed'] = { calls: [], aborted: 0, finished: 0 };
  window.__speed = h;
  type Tool = { name: string; execute: (input: Record<string, unknown>) => unknown };
  type Opts = { tools?: Tool[]; onText?: (p: { text: string; delta: string }) => void; signal?: AbortSignal; modelTier?: string; model?: string; effort?: string };
  const sleep = (ms: number, signal?: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      const t = setTimeout(resolve, ms);
      signal?.addEventListener('abort', () => {
        clearTimeout(t);
        reject(Object.assign(new Error('Stopped'), { code: 'cancelled' }));
      });
    });
  const sample = Object.assign(
    async (input: unknown, opts: Opts = {}) => {
      const messages = input as { role: string; content: string }[];
      const last = (messages.filter((m) => m.role === 'user').at(-1)?.content ?? '').split('The conversation starts here.').at(-1)!.trim().toLowerCase();
      h.calls.push({ tier: opts.modelTier, model: opts.model, effort: opts.effort, last, tools: opts.tools?.length ?? 0 });
      try {
        await sleep(150, opts.signal);
        if (last.includes('slept')) {
          const text = 'Logged 7 hours and the gym.';
          opts.onText?.({ text, delta: text });
          await opts.tools?.find((t) => t.name === 'log')?.execute({ numbers: { sleepHours: 7 }, routines: [{ name: 'Gym', done: true }] });
          // A second round would take this long; the page should not wait for it.
          await sleep(4000, opts.signal);
          h.finished++;
          return { text: `${text} Anything else?`, truncated: false, modelTierApplied: opts.modelTier };
        }
        const text = last.includes('think') ? 'Thought through: sleep first, then the gym at 7.' : 'Noted.';
        opts.onText?.({ text, delta: text });
        h.finished++;
        return { text, truncated: false, ...(opts.model ? { modelApplied: opts.model } : { modelTierApplied: opts.modelTier }) };
      } catch (e) {
        h.aborted++;
        throw e;
      }
    },
    { limits: async () => ({ tools: { maxCount: 16 } }) },
  );
  const STORE = '__fakeHostStore';
  const docs = (): Record<string, unknown> => JSON.parse(sessionStorage.getItem(STORE) ?? '{}') as Record<string, unknown>;
  const db = {
    doc: (path: string) => ({
      get: async () => {
        const d = docs()[path];
        return { exists: d !== undefined, data: () => (d === undefined ? undefined : JSON.parse(JSON.stringify(d))) };
      },
      set: async (data: unknown) => sessionStorage.setItem(STORE, JSON.stringify({ ...docs(), [path]: data })),
      delete: async () => {
        const next = docs();
        delete next[path];
        sessionStorage.setItem(STORE, JSON.stringify(next));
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
  await expect(page.getByTestId('tiles')).toBeVisible({ timeout: 30_000 });
  // Let the seed finish writing before talking.
  await page.waitForTimeout(1500);
}

async function openTalk(page: Page, phone: boolean) {
  if (phone && !(await page.getByTestId('talk-sheet').isVisible())) await page.getByTestId('talk-pill').click();
  await expect(page.getByTestId('conversation')).toBeVisible();
}

test.describe('speed', () => {
  test('a line to log ends after one clean round, Think deeper asks Opus, and the speed controls', async ({ page }, info) => {
    await page.addInitScript(installFakeHost);
    const phone = info.project.name === 'phone';
    await startDemo(page);
    await openTalk(page, phone);

    await page.getByTestId('voice-text').fill('slept 7 hours and did the gym');
    await page.getByTestId('voice-send').click();
    const reply = page.getByTestId('claude-line').last();
    await expect(reply).toContainText('Logged 7 hours and the gym.', { timeout: 8000 });
    // Finished by the page, well before the fake's second round would have ended, and not marked cut.
    await expect(page.getByTestId('writing')).toHaveCount(0, { timeout: 2500 });
    await expect(page.getByTestId('cut-mark')).toHaveCount(0);
    const first = await page.evaluate(() => window.__speed);
    expect(first.calls[0]).toMatchObject({ tier: 'default', effort: 'low' });
    expect(first.calls[0]!.model).toBeUndefined();
    expect(first.aborted).toBe(1);
    expect(first.finished).toBe(0);
    await expect(page.getByText('Last answer: the default tier.')).toBeVisible();

    await page.getByTestId('think-deeper').click();
    await expect(page.getByTestId('claude-line').last()).toContainText('Thought through', { timeout: 8000 });
    const second = await page.evaluate(() => window.__speed.calls[1]);
    expect(second).toMatchObject({ tier: 'complex', model: 'claude-opus-5-5', effort: 'medium', last: 'think that through properly.' });
    // After a deep answer there is nothing deeper to ask for.
    await expect(page.getByTestId('think-deeper')).toHaveCount(0);

    await page.getByTestId('settings-toggle').click();
    await expect(page.getByRole('radiogroup', { name: 'Speed', exact: true })).toBeVisible();
    await expect(page.getByTestId('effort-low')).toHaveText('Fast');
    await expect(page.getByTestId('effort-medium')).toHaveText('Balanced');
    await page.getByTestId('effort-medium').click();
    await expect(page.getByTestId('effort-medium')).toHaveAttribute('aria-checked', 'true');
    expect(await page.evaluate(() => localStorage.getItem('chronicle.voice.effortMode'))).toBe('medium');
    await page.screenshot({ path: info.outputPath(`${info.project.name}-speed-settings.png`) });
  });

  test('Speed check runs nine questions and shows a row for each, saving nothing to the talk', async ({ page }, info) => {
    await page.addInitScript(installFakeHost);
    await startDemo(page);
    await page.goto('/#/speed');
    await expect(page.getByText('This asks Claude nine short questions and uses a little of your plan.')).toBeVisible();
    await expect(page.getByTestId('speed-row')).toHaveCount(0);
    expect(await page.evaluate(() => window.__speed.calls.length)).toBe(0);
    await page.getByTestId('speed-start').click();
    await expect(page.getByTestId('speed-row')).toHaveCount(9, { timeout: 30_000 });
    const calls = await page.evaluate(() => window.__speed.calls.map((c) => c.tier));
    expect(calls).toEqual(['default', 'default', 'complex', 'default', 'default', 'complex', 'default', 'default', 'complex']);
    await expect(page.getByTestId('speed-copy')).toBeVisible();
    await page.screenshot({ path: info.outputPath(`${info.project.name}-speed-check.png`), fullPage: true });
    // Nothing went into the talk.
    await page.goto('/#/');
    await openTalk(page, info.project.name === 'phone');
    await expect(page.getByTestId('claude-line')).toHaveCount(0);
  });
});
