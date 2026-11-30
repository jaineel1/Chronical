import { describe, expect, it } from 'vitest';
import { DETAILS_ON_SCREEN, REST_ON_SCREEN, SPEECH_MAX_CHARS, SPEECH_START, forSpeech, nextSpeech, speakable, type SpeechProgress } from './voice';

/** Feed an answer in growing pieces, as it streams, and collect everything said. */
function stream(chunks: string[]): { said: string[]; steps: string[][] } {
  let p: SpeechProgress = SPEECH_START;
  let text = '';
  const said: string[] = [];
  const steps: string[][] = [];
  chunks.forEach((c, i) => {
    text += c;
    const r = nextSpeech(p, text, i === chunks.length - 1);
    p = r.progress;
    said.push(...r.pieces);
    steps.push(r.pieces);
  });
  return { said, steps };
}

describe('nextSpeech', () => {
  it('says complete sentences as they arrive and the rest when the answer is done', () => {
    const { steps } = stream(['Seven and a half hours are in. The gym', ' is done, and that is three this week. What did you', ' eat today?']);
    expect(steps).toEqual([['Seven and a half hours are in.'], ['The gym is done, and that is three this week.'], ['What did you eat today?']]);
  });

  it('waits for the space after a full stop, so a decimal is not a sentence end', () => {
    const p = nextSpeech(SPEECH_START, 'Your weight today is 71.', false);
    expect(p.pieces).toEqual([]);
    const q = nextSpeech(p.progress, 'Your weight today is 71.2 kg, steady on the week. Next', false);
    expect(q.pieces).toEqual(['Your weight today is 71.2 kg, steady on the week.']);
  });

  it('joins short sentences until a piece is long enough', () => {
    const { said } = stream(['Noted. Logged. What else happened today? ', 'Fine.']);
    expect(said).toEqual(['Noted. Logged. What else happened today?', 'Fine.']);
  });

  it('splits on line breaks and reads no markdown marks', () => {
    const { said } = stream(['## Your morning plan\n', '- **Gym** at six for an hour\n- Read twenty pages after breakfast\n', 'Done']);
    expect(said.join(' ')).toBe('Your morning plan. Gym at six for an hour. Read twenty pages after breakfast. Done.');
    expect(said.join(' ')).not.toMatch(/[*#-]/);
  });

  it('skips code blocks and tables and says once that the details are on screen', () => {
    const md = 'Here is the week in numbers for you.\n| Day | Sleep |\n|---|---|\n| Mon | 7 |\n\nAnd the script:\n```js\nconsole.log(1)\n```\nThat is all for now, sleep well.';
    const { said } = stream([md.slice(0, 40), md.slice(40, 90), md.slice(90)]);
    expect(said.filter((s) => s === DETAILS_ON_SCREEN)).toHaveLength(1);
    expect(said.join(' ')).not.toMatch(/console|Mon|\|/);
    expect(said[0]).toBe('Here is the week in numbers for you.');
    expect(said.at(-1)).toBe('That is all for now, sleep well.');
  });

  it('waits for a code block to close before going on', () => {
    const a = nextSpeech(SPEECH_START, 'Short intro line that is long enough.\n```\nlet x', false);
    expect(a.pieces).toEqual(['Short intro line that is long enough.']);
    const b = nextSpeech(a.progress, 'Short intro line that is long enough.\n```\nlet x = 1\n```\nAfter the code comes this.', true);
    expect(b.pieces).toEqual([DETAILS_ON_SCREEN, 'After the code comes this.']);
  });

  it('stops at about 900 characters and says the rest is on screen', () => {
    const sentence = 'This is one sentence of a long answer that goes on. ';
    const { said } = stream([sentence.repeat(30)]);
    expect(said.at(-1)).toBe(REST_ON_SCREEN);
    const spoken = said.slice(0, -1).join(' ');
    expect(spoken.length).toBeLessThanOrEqual(SPEECH_MAX_CHARS + 40);
    expect(spoken.length).toBeGreaterThan(SPEECH_MAX_CHARS - 80);
  });

  it('nothing more after the cap, however much more streams', () => {
    const sentence = 'This is one sentence of a long answer that goes on. ';
    let r = nextSpeech(SPEECH_START, sentence.repeat(30), false);
    r = nextSpeech(r.progress, sentence.repeat(40), true);
    expect(r.pieces).toEqual([]);
  });

  it('leading spaces in the stream change nothing', () => {
    const a = nextSpeech(SPEECH_START, '  First sentence that is long enough. Sec', false);
    const b = nextSpeech(a.progress, 'First sentence that is long enough. Second one.', true);
    expect([...a.pieces, ...b.pieces]).toEqual(['First sentence that is long enough.', 'Second one.']);
  });
});

describe('forSpeech and speakable', () => {
  it('drops marks and keeps the words', () => {
    expect(forSpeech('**Bold** and [a link](http://x) and `code`')).toBe('Bold and a link and code');
    expect(speakable('---\n')).toBe('');
  });
});
