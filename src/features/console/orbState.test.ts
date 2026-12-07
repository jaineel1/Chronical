import { describe, expect, it } from 'vitest';
import { ORB_LABEL, ORB_MOODS, formatElapsed, isActive, shouldPop } from './orbState';

describe('orb moods', () => {
  it('names every mood', () => {
    for (const mood of ORB_MOODS) expect(ORB_LABEL[mood]).toMatch(/^Claude /);
  });

  it('is active while listening, thinking or speaking', () => {
    expect(ORB_MOODS.filter(isActive)).toEqual(['listening', 'thinking', 'speaking']);
  });

  it('pops when the microphone opens or an answer starts, not between two active moods', () => {
    expect(shouldPop('idle', 'listening')).toBe(true);
    expect(shouldPop('armed', 'listening')).toBe(true);
    expect(shouldPop('idle', 'thinking')).toBe(true);
    expect(shouldPop(undefined, 'thinking')).toBe(true);
    expect(shouldPop('listening', 'thinking')).toBe(false);
    expect(shouldPop('thinking', 'speaking')).toBe(false);
    expect(shouldPop('thinking', 'idle')).toBe(false);
    expect(shouldPop('idle', 'armed')).toBe(false);
  });

  it('says how long Claude has been at it', () => {
    expect(formatElapsed(0)).toBe('0 s');
    expect(formatElapsed(14.7)).toBe('14 s');
    expect(formatElapsed(65)).toBe('1 min 05 s');
    expect(formatElapsed(-3)).toBe('0 s');
  });
});
