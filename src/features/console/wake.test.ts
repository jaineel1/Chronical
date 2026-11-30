import { describe, expect, it } from 'vitest';
import { afterWake, echoDecision, isGoodbye, isStopCommand, joinHeard, jotFromSpeech } from './wake';

describe('afterWake', () => {
  it('returns the command after the phrase', () => {
    expect(afterWake('Hey Claude, I slept seven hours')).toBe('I slept seven hours');
    expect(afterWake('ok claude open the map.')).toBe('open the map.');
    expect(afterWake('  Okay, Claude: brief me')).toBe('brief me');
  });

  it('accepts the ways speech-to-text spells it', () => {
    for (const heard of ['hey cloud log my weight', 'Hey, Clawed, log my weight', 'hi Claud log my weight', 'hello klaude log my weight']) {
      expect(afterWake(heard)).toBe('log my weight');
    }
  });

  it('no longer takes Clyde or Clod', () => {
    expect(afterWake('Hey Clyde log my weight')).toBeNull();
    expect(afterWake('hey clod log my weight')).toBeNull();
  });

  it('takes "ok" and "okay" only with the name spelled exactly', () => {
    expect(afterWake('ok cloud log it')).toBeNull();
    expect(afterWake('okay clawed log it')).toBeNull();
    expect(afterWake('OK Claude log it')).toBe('log it');
  });

  it('counts only at the start of a phrase or right after the end of a sentence', () => {
    expect(afterWake('I said hey claude to him')).toBeNull();
    expect(afterWake('so then okay claude was down')).toBeNull();
    expect(afterWake('That was long. Hey Claude, log it')).toBe('log it');
    expect(afterWake('Really? hey claude brief me')).toBe('brief me');
    expect(afterWake('"Done." Hey Claude stop')).toBe('stop');
  });

  it('uses the last phrase when it is said twice', () => {
    expect(afterWake('hey claude no wait. hey claude brief me')).toBe('brief me');
    expect(afterWake('Hey Claude. Hey Claude, brief me')).toBe('brief me');
    expect(afterWake('hey claude tell him hey claude')).toBe('tell him hey claude');
  });

  it('is empty when the phrase stands alone and null when it is absent', () => {
    expect(afterWake('Hey Claude.')).toBe('');
    expect(afterWake('they said the cloud was down')).toBeNull();
    expect(afterWake('whey claudette')).toBeNull();
    expect(afterWake('hey claudette')).toBeNull();
  });
});

describe('isStopCommand', () => {
  it('is a command made only of stop, wait, cancel or never mind', () => {
    for (const c of ['stop', 'Stop.', 'wait', 'cancel!', 'never mind', 'Nevermind.', ' stop ']) expect(isStopCommand(c)).toBe(true);
    for (const c of ['', 'stop logging my weight', 'wait, I meant 72', 'do not stop', 'cancel the gym routine']) expect(isStopCommand(c)).toBe(false);
  });
});

describe('joinHeard', () => {
  it('joins settled phrases with single spaces', () => {
    expect(joinHeard('', ' slept seven hours')).toBe('slept seven hours');
    expect(joinHeard('slept seven hours', ' and ran')).toBe('slept seven hours and ran');
    expect(joinHeard('kept', '   ')).toBe('kept');
  });
});

describe('stop and goodbye phrases', () => {
  it('a stop command by itself, optionally after "Claude" or "Hey Claude"', () => {
    for (const said of ['stop', 'Stop.', 'wait', 'hold on', 'Hold on!', 'cancel', 'never mind', 'nevermind', 'Claude, stop', 'hey claude stop', 'stop stop', 'wait, Claude'])
      expect(isStopCommand(said)).toBe(true);
    for (const said of ['stop logging my weight', 'wait for me at six', 'you should stop eating late', 'hold on to that thought for later'])
      expect(isStopCommand(said)).toBe(false);
  });

  it('goodbye ends the conversation only when said by itself', () => {
    for (const said of ['stop listening', 'Goodbye.', 'good bye', 'bye Claude', "that's all", 'That\u2019s all for now, thanks', 'that is all', 'Claude, stop listening', 'okay bye bye claude'])
      expect(isGoodbye(said)).toBe(true);
    for (const said of ['bye', 'say goodbye to sugar', "that's all I ate today", 'I will stop listening to podcasts'])
      expect(isGoodbye(said)).toBe(false);
  });
});

describe('echoDecision', () => {
  it('drops what is most likely the device voice coming back', () => {
    expect(echoDecision('Seven and a half hours are in, and the gym is done.')).toEqual({ kind: 'drop' });
    expect(echoDecision('You should stop eating late.')).toEqual({ kind: 'drop' });
  });

  it('a stop command stops; the wake phrase with words sends the words; the phrase alone wakes', () => {
    expect(echoDecision('stop')).toEqual({ kind: 'stop' });
    expect(echoDecision('hey claude, wait')).toEqual({ kind: 'stop' });
    expect(echoDecision('Hey Claude, actually I ran 5k')).toEqual({ kind: 'send', text: 'actually I ran 5k' });
    expect(echoDecision('hey claude')).toEqual({ kind: 'wake' });
  });
});

describe('jotFromSpeech', () => {
  it('takes "note" or "jot" with a pause at the very start', () => {
    expect(jotFromSpeech('note: call the bank Friday')).toBe('call the bank Friday');
    expect(jotFromSpeech('Jot, bench 70 6 6 5')).toBe('bench 70 6 6 5');
    expect(jotFromSpeech('Note. Invoice by Friday.')).toBe('Invoice by Friday.');
    expect(jotFromSpeech('  note - water 2 L')).toBe('water 2 L');
  });

  it('leaves everything else as talk', () => {
    expect(jotFromSpeech('note that I slept badly')).toBeUndefined();
    expect(jotFromSpeech('notebook: open it')).toBeUndefined();
    expect(jotFromSpeech('I made a note: call the bank')).toBeUndefined();
    expect(jotFromSpeech('jotting: things')).toBeUndefined();
    expect(jotFromSpeech('note:')).toBeUndefined();
    expect(jotFromSpeech('note: ...')).toBeUndefined();
  });
});
