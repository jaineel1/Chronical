import { expect, test } from '@playwright/test';
import { FakeStore, hostContext, restoreRealGame, withVoiceFaults } from './hostFake';

/**
 * The microphone and the voice cannot fail silently (round 11, the Claude iPhone app): host dictation
 * that never starts falls over to keyboard talk, a platform voice that rejects falls over to the
 * browser's voice, and the Voice check shows what each path did.
 */

test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop', 'makes its own phone and laptop'));

test('a mic tap with dead dictation falls over to keyboard talk, and a typed line is sent after the pause', async ({ browser }) => {
  const context = await hostContext(browser, new FakeStore(), 'phone');
  await withVoiceFaults(context, { dictation: 'dead', synth: true });
  const page = await context.newPage();
  await restoreRealGame(page);
  await page.getByTestId('talk-pill').click();
  await expect(page.getByTestId('conversation')).toBeVisible();

  await page.getByTestId('speak').click();
  await expect(page.getByTestId('voice-note')).toHaveText(
    "The microphone did not start here. Tap the mic again to talk with your keyboard's microphone.",
    { timeout: 5000 },
  );
  expect(await page.evaluate(() => window.__dictationStarts)).toBe(1);
  await expect(page.getByTestId('speak')).toHaveCount(0);

  await page.getByTestId('talk-mic').click();
  const box = page.getByTestId('voice-text');
  await expect(box).toBeFocused();
  await expect(page.getByTestId('keyboard-talk')).toBeVisible();
  await expect(page.getByTestId('voice-note')).toHaveCount(0);
  await box.pressSequentially('slept seven hours', { delay: 40 });
  await expect(page.getByTestId('you-line').last()).toHaveText('slept seven hours', { timeout: 5000 });
  await expect(page.getByTestId('claude-line').last()).toContainText('Noted.');
  await expect(box).toHaveValue('');
  await context.close();
});

test("a rejected platform voice falls over to the device's voice", async ({ browser }) => {
  const context = await hostContext(browser, new FakeStore(), 'laptop');
  await withVoiceFaults(context, { tts: 'rejects', synth: true });
  const page = await context.newPage();
  await restoreRealGame(page);
  const box = page.getByTestId('voice-text').first();
  await box.fill('how is the day');
  await box.press('Enter');
  await expect(page.getByTestId('claude-line').last()).toContainText('Noted.');
  await expect.poll(() => page.evaluate(() => window.__synth?.said ?? []), { timeout: 5000 }).toContain('Noted.');
  await expect(page.getByTestId('voice-none')).toHaveCount(0);
  await context.close();
});

test('the Voice check shows its rows and says which paths it will use', async ({ browser }) => {
  const context = await hostContext(browser, new FakeStore(), 'laptop');
  await withVoiceFaults(context, { dictation: 'dead', tts: 'rejects', synth: true });
  const page = await context.newPage();
  await restoreRealGame(page);
  await page.goto('/#/more');
  await page.getByRole('link', { name: /Voice check/ }).click();
  await expect(page).toHaveURL(/#\/voicecheck$/);
  await expect(page.getByTestId('voicecheck-row')).toHaveCount(6);
  await expect(page.getByTestId('voicecheck-verdict')).toHaveCount(0);

  await page.getByTestId('voicecheck-run').click();
  const verdict = page.getByTestId('voicecheck-verdict');
  await expect(verdict).toHaveText(
    "Here Chronicle listens through your keyboard's microphone (tap the mic, then the keyboard's mic key), and reads answers with the device's voice.",
    { timeout: 15_000 },
  );
  const rows = page.getByTestId('voicecheck-row');
  await expect(rows.nth(0)).toContainText(', Chrome');
  await expect(rows.nth(1)).toContainText('Offered. Nothing in 1.5 s, then stopped');
  await expect(rows.nth(2)).toContainText('Present. Not tried: the Claude page microphone is offered');
  await expect(rows.nth(3)).toContainText('Offered. Speak failed: Speech is not available here.');
  await expect(rows.nth(4)).toContainText('Present, 1 voice. Spoke and ended');
  await expect(rows.nth(5)).toContainText('Focused inside the tap');
  await expect(page.getByTestId('voicecheck-copy')).toBeVisible();
  expect(await page.evaluate(() => window.__synth?.said ?? [])).toContain('Voice check two.');
  await context.close();
});
