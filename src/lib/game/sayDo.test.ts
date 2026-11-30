import { describe, expect, it } from 'vitest';
import type { Quest } from '@/data/types';
import { sayDo, sayDoLine, sayDoText } from './sayDo';

const TODAY = '2026-11-26';
let n = 0;
const p = (done: boolean): Quest => ({ id: `q${++n}`, text: 'x', done, by: 'talk' });

describe('sayDo', () => {
  it('counts kept against made for the last 7 days and the 7 before', () => {
    const s = sayDo(
      [
        { date: '2026-11-20', quests: [p(true), p(false)] }, // first day of this week
        { date: '2026-11-25', quests: [p(true), p(true), ({ id: 'letter', text: 'x', done: false })] }, // a letter quest is not a promise
        { date: '2026-11-19', quests: [p(false)] }, // the week before
        { date: '2026-11-13', quests: [p(true)] }, // first day of the week before
        { date: '2026-11-12', quests: [p(true)] }, // too old
        { date: '2026-11-27', quests: [p(false)] }, // ahead
      ],
      TODAY,
    );
    expect(s).toEqual({ week: { kept: 3, made: 4 }, before: { kept: 1, made: 2 } });
    expect(sayDoText(s)).toBe('Kept 3 of 4 this week');
    expect(sayDoLine(s)).toBe('Promises kept: 3 of 4 in the last 7 days; 1 of 2 in the 7 days before.');
  });

  it("counts today's promises only once kept, so the number never drops during the day", () => {
    const s = sayDo([{ date: TODAY, quests: [p(true), p(false)] }], TODAY);
    expect(s.week).toEqual({ kept: 1, made: 1 });
  });

  it('says nothing when nothing was promised', () => {
    const s = sayDo([], TODAY);
    expect(sayDoText(s)).toBeUndefined();
    expect(sayDoLine(s)).toBeUndefined();
    expect(sayDoLine(sayDo([{ date: '2026-11-15', quests: [p(false)] }], TODAY))).toBe('Promises kept: none made in the last 7 days; 0 of 1 in the 7 days before.');
  });
});
