import { describe, expect, it } from 'vitest';
import { VOICE_CHECK_START, platformWords, voiceCheckDone, voiceCheckRows, voiceCheckText, voiceCheckVerdict, type VoiceCheckResult } from './VoiceCheckRows';

const IPHONE_APP = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

describe('voice check rows', () => {
  it('names the platform in plain words', () => {
    expect(platformWords(IPHONE_APP)).toBe("iPhone (iOS 18.1), an app's web view");
    expect(platformWords(IPHONE_SAFARI)).toBe('iPhone (iOS 17.5), Safari');
    expect(platformWords(WINDOWS)).toBe('Windows, Chrome');
    expect(platformWords('Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36')).toBe('Android 14, Chrome');
  });

  it('before the tap every row waits and there is no verdict', () => {
    const r = VOICE_CHECK_START(IPHONE_APP);
    expect(voiceCheckRows(r).map((x) => x.value).slice(1)).toEqual(['Not checked yet', 'Not checked yet', 'Not checked yet', 'Not checked yet', 'Not checked yet']);
    expect(voiceCheckRows(r)[2]!.label).toBe('Browser speech recognition');
    expect(voiceCheckDone(r)).toBe(false);
    expect(voiceCheckVerdict(r)).toBeNull();
  });

  it('the iPhone app case: dead mic, silent platform voice, working device voice', () => {
    const r: VoiceCheckResult = {
      ua: IPHONE_APP,
      mic: { kind: 'silent' },
      tts: { kind: 'threw', message: 'not_supported' },
      synth: { kind: 'ended', voices: 0, ms: 1200 },
      focus: true,
    };
    const rows = voiceCheckRows(r);
    expect(rows.map((x) => [x.label, x.value, x.ok])).toEqual([
      ['Device', "iPhone (iOS 18.1), an app's web view", null],
      ['Microphone (Claude page)', 'Offered. Nothing in 1.5 s, then stopped', false],
      ["Claude's voice", 'Offered. Speak failed: not_supported', false],
      ["Device's voice", 'Present, 0 voices. Spoke and ended after 1.2 s', true],
      ['Text box focus', 'Focused inside the tap', true],
    ]);
    expect(voiceCheckVerdict(r)).toBe(
      "Here Chronicle listens through your keyboard's microphone (tap the mic, then the keyboard's mic key), and reads answers with the device's voice.",
    );
    const text = voiceCheckText(r);
    expect(text.split('\n')[0]).toBe('Chronicle voice check');
    expect(text).toContain("Claude's voice: Offered. Speak failed: not_supported");
    expect(text).toContain(`User agent: ${IPHONE_APP}`);
  });

  it('nothing works: says so plainly', () => {
    const r: VoiceCheckResult = {
      ua: IPHONE_APP,
      mic: { kind: 'absent' },
      tts: { kind: 'absent' },
      synth: { kind: 'errored', voices: 3, code: 'not-allowed', started: false },
      focus: false,
    };
    expect(voiceCheckRows(r)[3]!.value).toBe('Present, 3 voices. Did not start: error not-allowed');
    expect(voiceCheckVerdict(r)).toBe('Here Chronicle listens through typing, since the text box did not take focus, and reads answers with no voice, so answers are shown only.');
  });

  it('the desktop case: all on the Claude page', () => {
    const r: VoiceCheckResult = {
      ua: WINDOWS,
      mic: { kind: 'started', how: 'state listening', ms: 80 },
      tts: { kind: 'started', ms: 300 },
      synth: { kind: 'started', voices: 1 },
      focus: true,
    };
    expect(voiceCheckRows(r)[1]!.value).toBe('Offered. Started (state listening, after 80 ms), then stopped');
    expect(voiceCheckVerdict(r)).toBe("Here Chronicle listens through the microphone of the Claude page, and reads answers with Claude's voice.");
  });

  it('the iPhone with browser recognition: it is the path, and each outcome reads plainly', () => {
    const base: VoiceCheckResult = {
      ua: IPHONE_SAFARI,
      mic: { kind: 'absent' },
      recognition: { kind: 'started', ms: 420 },
      tts: { kind: 'absent' },
      synth: { kind: 'ended', voices: 2, ms: 900 },
      focus: true,
    };
    expect(voiceCheckRows(base)[2]).toEqual({ label: 'Browser speech recognition', value: 'Present. Started after 420 ms, then stopped', ok: true });
    expect(voiceCheckVerdict(base)).toBe(
      "Here Chronicle listens through the browser's speech recognition (tap the mic once to talk hands-free), and reads answers with the device's voice.",
    );
    const row = (recognition: VoiceCheckResult['recognition']) => voiceCheckRows({ ...base, recognition })[2]!.value;
    expect(row({ kind: 'refused', code: 'not-allowed' })).toBe('Present. Refused: not-allowed');
    expect(row({ kind: 'errored', code: 'network' })).toBe('Present. Start failed: network');
    expect(row({ kind: 'silent' })).toBe('Present. Nothing in 1.5 s, then stopped');
    expect(row({ kind: 'absent' })).toBe('Not in this browser');
    expect(row({ kind: 'skipped' })).toBe('Present. Not tried: the Claude page microphone is offered');
    expect(row({ kind: 'flagged', code: 'not-allowed' })).toBe('Present. Refused earlier on this page: not-allowed');
    const refused = { ...base, recognition: { kind: 'refused', code: 'not-allowed' } } as VoiceCheckResult;
    expect(voiceCheckVerdict(refused)).toContain("your keyboard's microphone");
    expect(voiceCheckText(base)).toContain('Browser speech recognition: Present. Started after 420 ms, then stopped');
  });
});
