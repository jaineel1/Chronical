import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/**
 * The home screen of the claude.ai build: tiles, and the conversation with Claude. A fake host is
 * installed before the app loads: `sample` behaves like Claude with page tools (it calls `log` for
 * sleep and water, `propose` for new routines), streams its answer in pieces and stops when its
 * `signal` aborts; `dictation` and `tts` keep their handlers on `window` so the test can drive the
 * microphone (or resolve null, for views without voice); `db` is a small store kept in this tab's
 * sessionStorage (so it survives a reload, as the player's Claude save does) and `user` is one signed-in
 * player, so the page reads and writes its save as on claude.ai; `desktop` resolves null.
 */

const SHOTS = process.env.CHRONICLE_SHOTS ?? '';

async function shot(page: Page, info: TestInfo, name: string, fullPage = false) {
  const file = `${info.project.name}-${name}.png`;
  await page.screenshot({ path: info.outputPath(file), fullPage });
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/${file}`, fullPage });
  }
}

declare global {
  interface Window {
    __host: {
      /** Each answered call, with how many images it carried. */
      calls: { input: unknown; text: string; images: number }[];
      aborted: number;
      started: number;
      stopped: number;
      spoken: string[];
      /** Milliseconds the fake waits before it answers (the "thinking" state). */
      delay: number;
      partial?: (e: { text: string }) => void;
      final?: (e: { text: string }) => void;
      state?: (e: { state: string; reason?: string }) => void;
      ttsState?: (e: { state: string }) => void;
      /** What the fake device voice (speechSynthesis) said, silent unlock utterances left out. */
      said: string[];
      /** The fake device voice is speaking now. */
      saying: boolean;
      /** How long the fake device voice takes per utterance. */
      sayMs: number;
    };
  }
}

function installFakeHost(opts: { voice: boolean; images?: boolean }) {
  // No voice from the host means no microphone at all here: the browser's own recognition is gone too.
  if (!opts.voice) for (const k of ['SpeechRecognition', 'webkitSpeechRecognition']) Object.defineProperty(window, k, { value: undefined, configurable: true });
  const h: Window['__host'] = { calls: [], aborted: 0, started: 0, stopped: 0, spoken: [], delay: 600, said: [], saying: false, sayMs: 300 };
  window.__host = h;

  // The browser's own voice, faked: utterances start at once, end after sayMs, and are recorded.
  type U = { text: string; volume: number; rate: number; voice: unknown; onstart?: (e: unknown) => void; onend?: (e: unknown) => void; onerror?: (e: unknown) => void };
  const queue: U[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const next = () => {
    const u = queue[0];
    if (!u) {
      h.saying = false;
      return;
    }
    h.saying = u.volume > 0;
    if (u.volume > 0) h.said.push(u.text);
    u.onstart?.({});
    timer = setTimeout(() => {
      queue.shift();
      u.onend?.({});
      next();
    }, h.sayMs);
  };
  class FakeUtterance {
    volume = 1;
    rate = 1;
    voice: unknown = null;
    constructor(public text: string) {}
  }
  const synth = {
    speak: (u: U) => {
      queue.push(u);
      if (queue.length === 1) setTimeout(next, 0);
    },
    cancel: () => {
      clearTimeout(timer);
      const dropped = queue.splice(0);
      h.saying = false;
      dropped.forEach((u) => u.onerror?.({ error: 'interrupted' }));
    },
    getVoices: () => [{ name: 'Fake Natural', lang: 'en-US', voiceURI: 'fake-natural', default: true }],
    addEventListener: () => undefined,
  };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: FakeUtterance, configurable: true });

  type Tool = { name: string; execute: (input: Record<string, unknown>) => unknown };
  type Opts = { tools?: Tool[]; onText?: (p: { text: string; delta: string }) => void; signal?: AbortSignal; images?: Blob | Blob[] | FileList };
  const imageCount = (i: Opts['images']) => (!i ? 0 : i instanceof Blob ? 1 : Array.from(i as ArrayLike<Blob>).length);

  const cancelled = (text: string) => Object.assign(new Error('Stopped'), { code: 'cancelled', text });
  // A wait that ends early when the answer is stopped or cut into.
  const sleep = (ms: number, signal?: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) return reject(cancelled(''));
      const t = setTimeout(resolve, ms);
      signal?.addEventListener('abort', () => {
        clearTimeout(t);
        reject(cancelled(''));
      });
    });

  const sample = Object.assign(
    async (input: unknown, opts: Opts = {}) => {
      const messages = Array.isArray(input) ? (input as { role: string; content: string }[]) : [{ role: 'user', content: String(input) }];
      // The game's data rides in front of the first line: only what follows the marker is the player speaking.
      const said = (text: string) => text.split('The conversation starts here.').at(-1) ?? text;
      const last = said(
        messages
          .filter((m) => m.role === 'user')
          .at(-1)?.content ?? '',
      )
        .trim()
        .toLowerCase();
      const tool = (name: string) => opts.tools?.find((t) => t.name === name);
      let sofar = '';
      try {
        await sleep(h.delay, opts.signal);
        let text = 'Noted. What else happened today?';
        const shown = imageCount(opts.images);
        if (shown) {
          text = `I can see ${shown === 1 ? 'the photo' : `${shown} photos`}: rice, dal and a bowl of curd, about 20 g of protein.`;
        } else if (last.includes('sleep') || last.includes('slept')) {
          await tool('log')?.execute({ numbers: { sleepHours: 7.5, weightKg: 71.2 }, routines: [{ name: 'Gym', done: true }] });
          text =
            'Seven and a half hours and **71.2 kg** are in, and the gym is done.\n\n- Sleep is up on last week\n- Weight is steady\n\nWhat did you eat today?';
        } else if (last.includes('two routines')) {
          await tool('propose')?.execute({
            changes: [
              { kind: 'add_routine', name: 'Stretch 10 minutes', pillar: 'Body', weight: 2 },
              { kind: 'add_routine', name: 'Journal 5 lines', pillar: 'Mind', weight: 1 },
            ],
          });
          text = 'Two routines are ready: **Stretch 10 minutes** for Body and **Journal 5 lines** for Mind. Say yes and both are in.';
        } else if (last.includes('every day')) {
          // The demo already reads 20 pages a day, so the routine proposed here is a new one.
          await tool('propose')?.execute({ changes: [{ kind: 'add_routine', name: 'Stretch 10 minutes', pillar: 'Body', weight: 2 }] });
          text = 'I can add Stretch 10 minutes as a daily Body routine, weight 2. Say yes and it is in.';
        } else if (last.includes('water')) {
          await tool('log')?.execute({ numbers: { waterL: 2 } });
          text = 'Two litres of water are in.';
        } else if (last.includes('slowly')) {
          text = 'This answer is written slowly, a few words at a time, so it can be read on another screen and cut into before it ends.';
        } else if (last.includes('goals')) {
          text = 'Let us start with what matters most this term. Name one thing you want to be true by March.';
        }
        // Stream the answer in a few pieces, as the host does.
        const words = text.split(' ');
        const step = last.includes('slowly') ? 400 : 60;
        for (let i = 0; i < words.length; i += 4) {
          const delta = (i ? ' ' : '') + words.slice(i, i + 4).join(' ');
          sofar += delta;
          opts.onText?.({ text: sofar, delta });
          await sleep(step, opts.signal);
        }
        h.calls.push({ input, text, images: imageCount(opts.images) });
        return { text, truncated: false, modelApplied: 'claude-opus-5-5' };
      } catch (e) {
        h.aborted++;
        throw Object.assign(e as object, { text: sofar });
      }
    },
    {
      limits: async () =>
        opts.images === false
          ? { tools: { maxCount: 16 } }
          : { tools: { maxCount: 16 }, images: { maxCount: 4, maxInputBytes: 5_000_000, mediaTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] } },
    },
  );

  const dictation = {
    start: async () => {
      h.started++;
      h.state?.({ state: 'listening' });
    },
    stop: async () => {
      h.stopped++;
      h.state?.({ state: 'idle', reason: 'stopped' });
    },
    onPartial: (fn: (e: { text: string }) => void) => void (h.partial = fn),
    onFinal: (fn: (e: { text: string }) => void) => void (h.final = fn),
    onState: (fn: (e: { state: string; reason?: string }) => void) => void (h.state = fn),
  };

  const tts = {
    speak: async (text: string) => {
      h.spoken.push(text);
    },
    stop: () => undefined,
    onState: (fn: (e: { state: string }) => void) => void (h.ttsState = fn),
  };

  // The player's save, modelled on FakeStore in hostFake.ts, kept per tab so a reload finds it again.
  const STORE = '__fakeHostStore';
  const docs = (): Record<string, Record<string, unknown>> => JSON.parse(sessionStorage.getItem(STORE) ?? '{}') as Record<string, Record<string, unknown>>;
  const keep = (next: Record<string, Record<string, unknown>>) => sessionStorage.setItem(STORE, JSON.stringify(next));
  const db = {
    doc: (path: string) => ({
      get: async () => {
        const d = docs()[path];
        const copy = d ? (JSON.parse(JSON.stringify(d)) as Record<string, unknown>) : undefined;
        return { exists: !!copy, data: () => copy };
      },
      set: async (data: Record<string, unknown>) => keep({ ...docs(), [path]: JSON.parse(JSON.stringify(data)) as Record<string, unknown> }),
      delete: async () => {
        const next = docs();
        delete next[path];
        keep(next);
      },
    }),
  };
  const user = { id: async () => 'player-1' };

  (window as unknown as { claude: unknown }).claude = {
    use: async (name: string) =>
      name === 'sample'
        ? sample
        : name === 'db'
          ? db
          : name === 'user'
            ? user
            : !opts.voice
              ? null
              : name === 'dictation'
                ? dictation
                : name === 'tts'
                  ? tts
                  : null,
  };
}

/** Start the demo from the welcome screen and wait until the seed has finished writing. */
async function startDemo(page: Page) {
  await page.goto('/');
  await expect(page).toHaveURL(/#\/onboarding/);
  await expect(page.getByText(/kept in your Claude account/)).toBeVisible();
  await page.getByRole('button', { name: /try the demo first/i }).click();
  await expect(page).toHaveURL(/#\/$/);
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
  await page.reload();
  await expect(page.getByTestId('tiles')).toBeVisible();
  await expect(page.getByTestId('tile-now')).toBeVisible();
}

/** Bring up the conversation: on a phone it is a sheet from the talk pill; on a wide screen it is always there. */
async function openTalk(page: Page, phone: boolean) {
  if (phone && !(await page.getByTestId('talk-sheet').isVisible())) await page.getByTestId('talk-pill').click();
  await expect(page.getByTestId('conversation')).toBeVisible();
}

async function closeTalk(page: Page, phone: boolean) {
  if (phone) {
    await page.getByTestId('conversation-close').click();
    await expect(page.getByTestId('talk-sheet')).toHaveCount(0);
  }
}

async function say(page: Page, text: string) {
  await page.getByTestId('voice-text').fill(text);
  await page.getByTestId('voice-send').click();
}

/** Archive every routine and pause every goal straight in the store, then reload. */
async function clearGame(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('chronicle');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['routines', 'goals'], 'readwrite');
          const each = (name: string, fn: (row: Record<string, unknown>) => void) => {
            const store = tx.objectStore(name);
            store.getAll().onsuccess = (e) => {
              for (const row of (e.target as IDBRequest<Record<string, unknown>[]>).result) {
                fn(row);
                store.put(row);
              }
            };
          };
          each('routines', (r) => (r.archived = true));
          each('goals', (g) => {
            if (g.status === 'active') g.status = 'paused';
          });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  await page.reload();
}

test.describe('home screen (claude.ai build)', () => {
  test('tiles, talk, keep, propose, listen, and follow Claude to another screen', async ({ page }, info) => {
    await page.addInitScript(installFakeHost, { voice: true });
    const phone = info.project.name === 'phone';
    await startDemo(page);

    // Home is the tiles, not the Morning letter.
    await expect(page.locator('.letter')).toHaveCount(0);
    for (const id of ['tile-now', 'tile-journey', 'tile-today', 'tile-upcoming', 'tile-pillars', 'tile-numbers', 'tile-knows'])
      await expect(page.getByTestId(id)).toBeVisible();
    // Promises live in Coming up; Now and Claude's read open their own screens.
    await expect(page.getByTestId('tile-quests')).toHaveCount(0);
    await expect(page.getByTestId('tile-now-open')).toHaveAttribute('href', '#/now');
    await expect(page.getByTestId('tile-knows-open')).toHaveAttribute('href', '#/read');
    await expect(page.getByTestId('player-level')).toHaveText(/^\d+$/);
    await expect(page.getByTestId('pillar-BODY')).toBeVisible();
    await expect(page.getByTestId('week-strip')).toBeVisible();
    await expect(page.getByTestId('talk-pill')).toContainText('Ask Claude');
    await page.waitForTimeout(800);
    await shot(page, info, '01-idle');
    await shot(page, info, '01-idle-full', true);

    // A tile opens its detail: the pillars show sub-stats, potential and trends.
    await page.getByTestId('tile-pillars-open').click();
    const pillars = page.getByTestId('detail-pillars');
    await expect(pillars).toBeVisible();
    await expect(pillars.getByTestId('potential-BODY')).toBeVisible();
    await expect(pillars).toContainText('Strength');
    await page.waitForTimeout(400);
    await shot(page, info, '02-detail-pillars');
    await page.keyboard.press('Escape');
    await expect(pillars).toHaveCount(0);

    // The numbers have a table of their 14 days.
    await page.getByTestId('tile-numbers-open').click();
    await expect(page.getByTestId('detail-numbers').locator('table')).toBeVisible();
    await page.getByTestId('sheet-close').click();

    // The conversation, empty: the orb on its stage, a greeting, things to start with.
    await openTalk(page, phone);
    await expect(page.getByTestId('voice-status')).toHaveText('Ready');
    await expect(page.getByTestId('greeting')).toBeVisible();
    await expect(page.getByTestId('openers')).toBeVisible();
    await expect(page.getByTestId('conversation')).not.toContainText('Game master');
    await page.waitForTimeout(500);
    await shot(page, info, '03-talk-empty');

    // Type a line: thinking, then the reply with what was kept where.
    await page.evaluate(() => (window.__host.delay = 1800));
    await say(page, 'I slept 7.5 hours, weighed 71.2 and did the gym');
    await expect(page.getByTestId('voice-status')).toHaveText(/Thinking/);
    await expect(page.getByTestId('you-line')).toContainText('I slept 7.5 hours');
    await page.waitForTimeout(1200);
    await shot(page, info, '04-thinking');
    await expect(page.getByTestId('claude-line').last()).toContainText('71.2 kg are in', { timeout: 10_000 });
    await page.evaluate(() => (window.__host.delay = 400));
    const kept = page.getByTestId('kept').last();
    await expect(kept).toContainText("Today's log");
    await expect(kept).toContainText('Sleep 7.5 h');
    await expect(page.getByTestId('claude-line').last().locator('strong')).toHaveText('71.2 kg');
    await expect(page.getByTestId('claude-line').last().locator('.md li')).toHaveCount(2);
    await expect(page.getByTestId('conversation')).toContainText('Last answer: claude-opus-5-5.');
    await page.waitForTimeout(500);
    await shot(page, info, '05-reply-kept');

    // The tiles moved.
    await closeTalk(page, phone);
    const numbers = page.getByTestId('number-tiles');
    await expect(numbers).toContainText('7.5');
    await expect(numbers).toContainText('71.2');

    // Two changes are proposed and wait for a yes; Apply all takes both.
    await openTalk(page, phone);
    await say(page, 'add two routines for me');
    const pending = page.getByTestId('pending');
    await expect(pending.getByTestId('pending-row')).toHaveCount(2);
    await expect(pending).toContainText('Add the routine "Stretch 10 minutes"');
    await expect(pending).toContainText('Add the routine "Journal 5 lines"');
    await page.waitForTimeout(500);
    await shot(page, info, '06-pending');
    await pending.getByTestId('pending-apply-all').click();
    await expect(pending).toHaveCount(0);
    await expect(page.getByTestId('kept').last()).toContainText('The game');
    await closeTalk(page, phone);
    await page.getByTestId('tile-today-open').click();
    await expect(page.getByTestId('detail-today')).toContainText('Stretch 10 minutes');
    await expect(page.getByTestId('detail-today')).toContainText('Journal 5 lines');
    await shot(page, info, '07-detail-today');
    await page.getByTestId('sheet-close').click();

    // Speak from the talk pill: hands-free, the microphone opens inside the press for a conversation.
    await page.getByTestId('pill-mic').click();
    await expect.poll(() => page.evaluate(() => window.__host.started)).toBe(1);
    await expect(page.getByTestId('conversation')).toBeVisible();
    await expect(page.getByTestId('voice-status')).toContainText('Listening');
    await expect(page.getByTestId('end-chat')).toBeVisible();
    await page.evaluate(() => window.__host.partial?.({ text: 'I drank two litres' }));
    await expect(page.getByTestId('heard')).toContainText('I drank two litres');
    await page.evaluate(() => window.__host.final?.({ text: 'I drank two litres of water' }));
    await expect(page.getByTestId('heard')).toContainText('I drank two litres of water');
    await shot(page, info, '08-listening');
    await expect(page.getByTestId('talk-turns')).toContainText('I drank two litres of water', { timeout: 10_000 });
    await expect(page.getByTestId('talk-turns')).toContainText('Two litres of water are in.', { timeout: 10_000 });
    // Said in the device's voice, and the microphone stayed open.
    await expect.poll(() => page.evaluate(() => window.__host.said)).toContain('Two litres of water are in.');
    expect(await page.evaluate(() => window.__host.stopped)).toBe(0);
    await page.getByTestId('end-chat').first().click();
    await expect.poll(() => page.evaluate(() => window.__host.stopped)).toBe(1);

    // Hey Claude: the microphone stays open and waits for the phrase; answers are spoken in the device's voice.
    await page.getByTestId('wake').click();
    await expect(page.getByTestId('voice-status')).toHaveText('Say "Hey Claude"');
    await expect(page.getByTestId('wake-help')).toContainText("spoken in the device's voice");
    await page.waitForTimeout(400);
    await shot(page, info, '09-wake-armed');
    await page.getByTestId('wake').click();
    await expect(page.getByTestId('voice-status')).toHaveText('Ready');

    // Settings: thinking depth.
    await page.getByTestId('settings-toggle').click();
    await expect(page.getByTestId('voice-settings')).toBeVisible();
    await page.getByTestId('effort-high').click();
    await expect(page.getByTestId('effort-high')).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('settings-toggle').click();

    // The Morning letter has its own place.
    await page.goto('/#/morning');
    await expect(page.locator('.letter').first()).toBeVisible();

    // Another screen: the dock shows the answer being written, and opens the conversation there.
    await page.goto('/#/');
    await openTalk(page, phone);
    await expect(page.getByTestId('voice-status')).toHaveText('Ready');
    await say(page, 'tell me something slowly');
    // The phone's sheet stays open from screen to screen: close it to see the dock's pill.
    await closeTalk(page, phone);
    await page.goto('/#/map');
    const dock = page.getByTestId('voice-dock');
    await expect(dock).toBeVisible();
    await expect(dock).toContainText(/Thinking|written slowly/);
    await expect(dock).toContainText('written slowly', { timeout: 10_000 });
    await shot(page, info, '10-dock-map');
    if (phone) {
      // The dock sits above the navigation, never on it.
      const nav = page.getByRole('navigation', { name: 'Main' }).last();
      const [d, n] = await Promise.all([dock.boundingBox(), nav.boundingBox()]);
      if (d && n && (await nav.isVisible())) expect(d.y + d.height).toBeLessThanOrEqual(n.y);
    }
    await dock.click();
    await expect(page).toHaveURL(/#\/map$/);
    await expect(page.getByTestId('conversation')).toBeVisible();
    await expect(dock).toHaveAttribute('aria-expanded', 'true');
  });

  test('Stop while an answer streams, and cutting in with a new line', async ({ page }, info) => {
    await page.addInitScript(installFakeHost, { voice: true });
    const phone = info.project.name === 'phone';
    await startDemo(page);
    await openTalk(page, phone);
    await page.evaluate(() => (window.__host.delay = 200));

    // The composer never locks: while Claude writes it offers Stop and says a new line cuts in.
    await say(page, 'tell me something slowly');
    await expect(page.getByTestId('writing')).toContainText('written slowly', { timeout: 10_000 });
    await expect(page.getByTestId('cut-hint')).toContainText('cut in');
    await expect(page.getByTestId('voice-stop')).toBeVisible();
    await expect(page.getByTestId('voice-text')).toBeEditable();
    await shot(page, info, '11-streaming');
    await page.getByTestId('voice-stop').click();
    await expect.poll(() => page.evaluate(() => window.__host.aborted)).toBe(1);
    await expect(page.getByTestId('writing')).toHaveCount(0);

    await say(page, 'tell me something slowly');
    await expect(page.getByTestId('writing')).toContainText('written slowly', { timeout: 10_000 });
    await page.getByTestId('voice-text').fill('actually, log two litres of water');
    await expect(page.getByTestId('voice-send')).toBeEnabled();
    await page.getByTestId('voice-send').click();
    await expect(page.getByTestId('talk-turns')).toContainText('Two litres of water are in.', { timeout: 10_000 });
    await expect(page.getByTestId('cut-mark').first()).toBeVisible();
    await page.waitForTimeout(400);
    await shot(page, info, '12-cut-off');
  });

  test('a game with no routines and no goals invites the setup talk', async ({ page }, info) => {
    await page.addInitScript(installFakeHost, { voice: true });
    const phone = info.project.name === 'phone';
    await startDemo(page);
    await clearGame(page);
    const setup = page.getByTestId('tile-setup');
    await expect(setup).toBeVisible();
    await expect(page.getByTestId('tile-today')).toHaveCount(0);
    await page.waitForTimeout(500);
    await shot(page, info, '13-setup');
    await setup.getByRole('button', { name: 'Set my goals' }).click();
    await expect(page.getByTestId('conversation')).toBeVisible();
    await expect(page.getByTestId('you-line')).toContainText('Set my goals');
    await expect(page.getByTestId('talk-turns')).toContainText('Name one thing you want', { timeout: 10_000 });
    if (phone) await closeTalk(page, phone);
  });

  test('Start fresh asks twice, then opens the setup talk', async ({ page }, info) => {
    await page.addInitScript(installFakeHost, { voice: true });
    await startDemo(page);
    await page.getByTestId('more-menu').click();
    const item = page.getByTestId('fresh-start');
    await expect(item).toContainText(/Clear \d+ routines? and \d+ goals?/);
    await item.click();
    const confirm = page.getByTestId('fresh-start-confirm');
    await expect(confirm).toBeVisible();
    await expect(page.getByTestId('fresh-start-panel')).toContainText('Your logs, letters, stats and the talk stay');
    await shot(page, info, '14-fresh-confirm');
    await confirm.click();
    await expect(page.getByTestId('fresh-result')).toContainText(/Archived \d+ routines?, parked \d+ goals?\./);
    await expect(page.getByTestId('openers')).toContainText('Build my routines');
    await shot(page, info, '15-fresh-done');
  });

  test('where there is no voice, typing is the way in', async ({ page }, info) => {
    await page.addInitScript(installFakeHost, { voice: false });
    const phone = info.project.name === 'phone';
    await startDemo(page);
    await expect(page.getByTestId('pill-mic')).toHaveCount(0);
    await openTalk(page, phone);
    await expect(page.getByTestId('speak')).toHaveCount(0);
    await expect(page.getByTestId('wake')).toHaveCount(0);
    await expect(page.getByTestId('conversation')).toContainText('No microphone in this view');
    await expect(page.getByTestId('voice-text')).toHaveAttribute('placeholder', 'Type to Claude');
    await shot(page, info, '16-no-voice');
    await say(page, 'I drank water');
    await expect(page.getByTestId('talk-turns')).toContainText('Two litres of water are in.', { timeout: 10_000 });
    expect(await page.evaluate(() => window.__host.spoken.length)).toBe(0);
    // No Claude voice here, but the device's own reads the answer: the press on Send unlocked it.
    await expect.poll(() => page.evaluate(() => window.__host.said)).toContain('Two litres of water are in.');
  });

  test('a photo goes with its question, shows in the bubble, and a later line carries none', async ({ page }, info) => {
    await page.addInitScript(installFakeHost, { voice: false });
    const phone = info.project.name === 'phone';
    await startDemo(page);
    await openTalk(page, phone);
    await expect(page.getByRole('button', { name: 'Add a photo' })).toBeVisible();
    // A small real PNG (8 by 8, orange), so the browser decodes and re-encodes it.
    const png = await page.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 8;
      c.height = 8;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#ff8a1f';
      ctx.fillRect(0, 0, 8, 8);
      return c.toDataURL('image/png').split(',')[1]!;
    });
    await page.getByTestId('photo-input').setInputFiles({ name: 'meal.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await expect(page.getByTestId('attached-photo')).toHaveCount(1);
    await shot(page, info, '20-photo-attached');
    await say(page, 'How much protein is in this?');
    await expect(page.getByTestId('talk-turns')).toContainText('I can see the photo', { timeout: 10_000 });
    // The call is recorded once its answer has finished streaming.
    await expect.poll(() => page.evaluate(() => window.__host.calls.map((c) => c.images))).toEqual([1]);
    await expect(page.getByTestId('attached-photo')).toHaveCount(0);
    await expect(page.getByTestId('you-photo')).toHaveCount(1);
    await expect(page.getByTestId('you-photo')).toHaveAttribute('src', /^data:image\/jpeg/);
    await shot(page, info, '21-photo-answered');
    await say(page, 'I drank water');
    await expect(page.getByTestId('talk-turns')).toContainText('Two litres of water are in.', { timeout: 10_000 });
    await expect.poll(() => page.evaluate(() => window.__host.calls.map((c) => c.images))).toEqual([1, 0]);
  });

  test('where the view cannot send photos there is no photo button', async ({ page }, info) => {
    await page.addInitScript(installFakeHost, { voice: false, images: false });
    const phone = info.project.name === 'phone';
    await startDemo(page);
    await openTalk(page, phone);
    await expect(page.getByTestId('voice-text')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add a photo' })).toHaveCount(0);
    await expect(page.getByTestId('photo-input')).toHaveCount(0);
  });

  test('Clear chat asks twice, then the talk starts empty, and stays empty after a reload', async ({ page }, info) => {
    await page.addInitScript(installFakeHost, { voice: true });
    const phone = info.project.name === 'phone';
    await startDemo(page);
    await openTalk(page, phone);
    await say(page, 'I drank water');
    await expect(page.getByTestId('talk-turns')).toContainText('Two litres of water are in.', { timeout: 10_000 });
    await page.getByTestId('settings-toggle').click();
    await page.getByTestId('clear-chat').click();
    await expect(page.getByTestId('clear-chat-panel')).toContainText('Claude starts fresh');
    await shot(page, info, '17-clear-chat');
    await page.getByTestId('clear-chat-confirm').click();
    await expect(page.getByTestId('talk-turns')).toHaveCount(0);
    await expect(page.getByTestId('openers')).toBeVisible();
    await page.reload();
    await openTalk(page, phone);
    await expect(page.getByTestId('openers')).toBeVisible();
    await expect(page.getByTestId('talk-turns')).toHaveCount(0);
    // The next line goes to Claude alone, without the cleared talk.
    await say(page, 'what now');
    await expect(page.getByTestId('you-line')).toHaveCount(1);
    await expect(page.getByTestId('claude-line')).toHaveCount(1, { timeout: 10_000 });
    const last = await page.evaluate(() => JSON.stringify(window.__host.calls.at(-1)?.input));
    expect(last).not.toContain('I drank water');
  });

  test('a hands-free exchange: two turns with one press, the echo dropped, stop cuts in, goodbye ends it', async ({ page }, info) => {
    await page.addInitScript(installFakeHost, { voice: true });
    const phone = info.project.name === 'phone';
    await startDemo(page);
    await page.evaluate(() => (window.__host.sayMs = 1500));
    await page.getByTestId('pill-mic').click();
    await expect(page.getByTestId('pill-mic')).toHaveAttribute('aria-label', 'End the conversation');
    await expect.poll(() => page.evaluate(() => window.__host.started)).toBe(1);

    // First turn: a pause sends it, the answer is spoken.
    await page.evaluate(() => window.__host.final?.({ text: 'I drank two litres of water' }));
    await expect.poll(() => page.evaluate(() => window.__host.said), { timeout: 10_000 }).toContain('Two litres of water are in.');
    await expect(page.getByTestId('voice-status').first()).toHaveText('Speaking');
    await expect(page.getByTestId('cut-in-hint').first()).toHaveText('Say stop to cut in');
    await shot(page, info, '18-hands-free-speaking');
    // Its own voice comes back through the microphone: not a line of the player's.
    await page.evaluate(() => window.__host.final?.({ text: 'Two litres of water are in.' }));
    await expect.poll(() => page.evaluate(() => window.__host.saying), { timeout: 5000 }).toBe(false);
    await page.waitForTimeout(800);
    await expect(page.getByTestId('you-line')).toHaveCount(1);

    // Second turn, no press: listening went on.
    await page.evaluate(() => window.__host.final?.({ text: 'I slept 7.5 hours and did the gym' }));
    await expect(page.getByTestId('you-line')).toHaveCount(2, { timeout: 5000 });
    await expect.poll(() => page.evaluate(() => window.__host.said.join(' ')), { timeout: 10_000 }).toContain('71.2 kg are in');
    const said = await page.evaluate(() => window.__host.said.join(' '));
    expect(said).not.toContain('**');
    // "Stop" while it speaks: the voice stops, nothing is sent.
    await page.evaluate(() => window.__host.final?.({ text: 'stop' }));
    await expect.poll(() => page.evaluate(() => window.__host.saying)).toBe(false);
    await page.waitForTimeout(1600);
    await expect(page.getByTestId('you-line')).toHaveCount(2);
    expect(await page.evaluate(() => window.__host.started)).toBe(1);
    expect(await page.evaluate(() => window.__host.stopped)).toBe(0);
    expect(await page.evaluate(() => window.__host.spoken.length)).toBe(0);

    // Goodbye ends the conversation: the microphone closes, nothing is sent.
    await page.waitForTimeout(700);
    await page.evaluate(() => window.__host.final?.({ text: 'goodbye' }));
    await expect.poll(() => page.evaluate(() => window.__host.stopped), { timeout: 5000 }).toBe(1);
    await expect(page.getByTestId('pill-mic')).toHaveAttribute('aria-label', 'Start a conversation');
    await expect(page.getByTestId('you-line')).toHaveCount(2);
    if (phone) await expect(page.getByTestId('conversation')).toBeVisible();
  });

  test("five places, the Letter in the Day, More opening the home sheets, and Claude's read as a screen", async ({ page }, info) => {
    await page.addInitScript(installFakeHost, { voice: true });
    await startDemo(page);
    const nav = page.locator('nav[aria-label="Main"]:visible');
    await expect(nav.getByRole('link')).toHaveText(['Home', 'Day', 'Journey', 'Brain', 'More']);

    // Where Claude is on the page, the letter is a screen of the Day.
    await nav.getByRole('link', { name: 'Day' }).click();
    const day = page.getByRole('navigation', { name: 'Day' });
    await expect(day.getByRole('link')).toHaveText(['Now', 'Coming up', 'Food', 'Feelings', 'Morning', 'Campfire', 'Brief', 'To-do', 'Week']);
    await day.getByRole('link', { name: 'Morning' }).click();
    await expect(page.locator('.letter').first()).toBeVisible();
    await expect(day.getByRole('link', { name: 'Morning' })).toHaveAttribute('aria-current', 'page');

    // More opens the sheets that live on the home.
    await nav.getByRole('link', { name: 'More' }).click();
    await page.getByRole('link', { name: /^Promises and quests/ }).click();
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.getByTestId('detail-quests')).toBeVisible();
    await page.keyboard.press('Escape');
    await nav.getByRole('link', { name: 'More' }).click();
    await page.getByRole('link', { name: /^Life areas/ }).click();
    await expect(page.getByTestId('detail-areas')).toBeVisible();
    await shot(page, info, '20-areas-from-more');
    await page.keyboard.press('Escape');

    // The read tile opens the read; asking for it opens the talk right there with the line sent.
    await page.getByTestId('tile-knows-open').click();
    await expect(page).toHaveURL(/#\/read$/);
    await expect(page.getByRole('navigation', { name: 'Brain' }).getByRole('link', { name: "Claude's read" })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('read-screen')).toBeVisible();
    await shot(page, info, '21-read');
    await page.getByTestId('read-update').click();
    await expect(page).toHaveURL(/#\/read$/);
    await expect(page.getByTestId('conversation').getByTestId('you-line').first()).toContainText('Read my whole life');
  });
});
