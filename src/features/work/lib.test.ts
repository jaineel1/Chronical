import { describe, expect, it } from 'vitest';
import { dueText, hoursText, sessionText, statusSaid } from './lib';
import { minutesTyped } from './SessionForm';

describe('work words', () => {
  it('says hours and sessions plainly', () => {
    expect([hoursText(0), hoursText(45), hoursText(90), hoursText(120)]).toEqual(['0 h', '45 min', '1.5 h', '2 h']);
    expect([sessionText(45), sessionText(90), sessionText(120)]).toEqual(['45 min', '1 h 30 min', '2 h']);
  });

  it('says due dates like the rest of the app', () => {
    expect(dueText({ dueDate: '2026-12-10' }, '2026-12-01')).toBe('due in 9 days');
    expect(dueText({ dueDate: '2026-11-29' }, '2026-12-01')).toBe('2 days late');
    expect(dueText({}, '2026-12-01')).toBeUndefined();
  });

  it('reads a status loosely', () => {
    expect([statusSaid('on hold'), statusSaid('Finished'), statusSaid('active'), statusSaid('maybe')]).toEqual(['paused', 'done', 'active', undefined]);
  });

  it('reads typed time', () => {
    expect([minutesTyped('90'), minutesTyped('1:30'), minutesTyped('1.5h'), minutesTyped('2 h'), minutesTyped('45m'), minutesTyped('1h15')]).toEqual([90, 90, 90, 120, 45, 75]);
    expect([minutesTyped(''), minutesTyped('0'), minutesTyped('17h'), minutesTyped('lots')]).toEqual([undefined, undefined, undefined, undefined]);
  });
});
