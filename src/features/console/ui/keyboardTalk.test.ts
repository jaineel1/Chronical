import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TALK_BLUR_MS, TALK_PAUSE_MS, createKeyboardTalk } from './keyboardTalk';

function setup() {
  let field = '';
  let echo = false;
  const sent: string[] = [];
  const changes: boolean[] = [];
  const talk = createKeyboardTalk({
    read: () => field,
    clear: () => {
      field = '';
    },
    send: (line) => sent.push(line),
    echoing: () => echo,
    onChange: (on) => changes.push(on),
  });
  const type = (value: string) => {
    field = value;
    talk.input(value);
  };
  return {
    talk,
    sent,
    changes,
    type,
    field: () => field,
    setField: (v: string) => {
      field = v;
    },
    echo: (on: boolean) => {
      echo = on;
    },
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('keyboard-mic talk', () => {
  it('sends once after the pause, clears the field, and stays on', () => {
    const t = setup();
    t.talk.start();
    t.type('slept seven hours');
    vi.advanceTimersByTime(TALK_PAUSE_MS - 1);
    expect(t.sent).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(t.sent).toEqual(['slept seven hours']);
    expect(t.field()).toBe('');
    expect(t.talk.on).toBe(true);
    vi.advanceTimersByTime(TALK_PAUSE_MS * 3);
    expect(t.sent).toEqual(['slept seven hours']);
    // He keeps talking: the next line goes the same way.
    t.type('and did the gym');
    vi.advanceTimersByTime(TALK_PAUSE_MS);
    expect(t.sent).toEqual(['slept seven hours', 'and did the gym']);
  });

  it('restarts the pause on every input event', () => {
    const t = setup();
    t.talk.start();
    t.type('slept');
    vi.advanceTimersByTime(TALK_PAUSE_MS - 300);
    t.type('slept seven');
    vi.advanceTimersByTime(TALK_PAUSE_MS - 300);
    t.type('slept seven hours');
    vi.advanceTimersByTime(TALK_PAUSE_MS - 1);
    expect(t.sent).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(t.sent).toEqual(['slept seven hours']);
  });

  it('never sends an empty or whitespace-only line', () => {
    const t = setup();
    t.talk.start();
    t.type('   \n ');
    vi.advanceTimersByTime(TALK_PAUSE_MS * 2);
    t.type('hi');
    t.type('');
    vi.advanceTimersByTime(TALK_PAUSE_MS * 2);
    expect(t.sent).toEqual([]);
  });

  it('does not send while a composition is in progress, and counts the pause from its end', () => {
    const t = setup();
    t.talk.start();
    t.talk.compositionStart();
    t.type('namaste');
    vi.advanceTimersByTime(TALK_PAUSE_MS * 3);
    expect(t.sent).toEqual([]);
    t.talk.compositionEnd();
    vi.advanceTimersByTime(TALK_PAUSE_MS - 1);
    expect(t.sent).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(t.sent).toEqual(['namaste']);
  });

  it('a composition starting after the pause began holds the line', () => {
    const t = setup();
    t.talk.start();
    t.type('lunch');
    vi.advanceTimersByTime(1000);
    t.talk.compositionStart();
    vi.advanceTimersByTime(TALK_PAUSE_MS * 2);
    expect(t.sent).toEqual([]);
  });

  it('does nothing while off: the laptop and plain typing are untouched', () => {
    const t = setup();
    t.type('just typing');
    vi.advanceTimersByTime(TALK_PAUSE_MS * 2);
    expect(t.sent).toEqual([]);
    expect(t.field()).toBe('just typing');
  });

  it('drops text arriving while the device voice speaks, and in its tail', () => {
    const t = setup();
    t.talk.start();
    t.echo(true);
    t.type('Seven hours are in');
    expect(t.field()).toBe('');
    vi.advanceTimersByTime(TALK_PAUSE_MS * 2);
    expect(t.sent).toEqual([]);
    t.echo(false);
    t.type('what about lunch');
    vi.advanceTimersByTime(TALK_PAUSE_MS);
    expect(t.sent).toEqual(['what about lunch']);
  });

  it('a line waiting its pause when the voice starts is not sent over the voice', () => {
    const t = setup();
    t.talk.start();
    t.type('half a line');
    t.echo(true);
    vi.advanceTimersByTime(TALK_PAUSE_MS);
    expect(t.sent).toEqual([]);
    expect(t.field()).toBe('');
  });

  it('Stop ends the mode and the pause under way', () => {
    const t = setup();
    t.talk.start();
    t.type('never mind');
    t.talk.stop();
    vi.advanceTimersByTime(TALK_PAUSE_MS * 2);
    expect(t.sent).toEqual([]);
    expect(t.talk.on).toBe(false);
    expect(t.changes).toEqual([true, false]);
  });

  it('a long blur ends the mode; a short one does not', () => {
    const t = setup();
    t.talk.start();
    t.talk.blur();
    vi.advanceTimersByTime(TALK_BLUR_MS - 1);
    t.talk.focus();
    vi.advanceTimersByTime(TALK_BLUR_MS * 2);
    expect(t.talk.on).toBe(true);
    t.talk.blur();
    vi.advanceTimersByTime(TALK_BLUR_MS);
    expect(t.talk.on).toBe(false);
    expect(t.changes).toEqual([true, false]);
  });

  it('settle forgets the pause when the line was sent or jotted by hand', () => {
    const t = setup();
    t.talk.start();
    t.type('water 2 L');
    t.setField('');
    t.talk.settle();
    vi.advanceTimersByTime(TALK_PAUSE_MS * 2);
    expect(t.sent).toEqual([]);
    expect(t.talk.on).toBe(true);
  });
});
