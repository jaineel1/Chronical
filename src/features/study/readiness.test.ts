import { describe, expect, it } from 'vitest';
import type { StudySubject, StudyTopic } from '@/data/types';
import { countdown, minutesText, nearestExam, readiness, studyNext } from './readiness';

const base = { createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z' };
const subject = (id: string, extra: Partial<StudySubject> = {}): StudySubject => ({ ...base, id, name: id, ...extra });
const topic = (id: string, subjectId: string, level: number, extra: Partial<StudyTopic> = {}): StudyTopic => ({ ...base, id, subjectId, name: id, level, ...extra });

describe('readiness', () => {
  it('is the mean level over 3 as a percentage', () => {
    expect(readiness([{ level: 0 }, { level: 3 }])).toBe(50);
    expect(readiness([{ level: 1 }, { level: 1 }, { level: 2 }])).toBe(44);
    expect(readiness([{ level: 3 }])).toBe(100);
    expect(readiness([])).toBeUndefined();
  });
});

describe('what to study next', () => {
  const today = '2026-11-30';
  const os = subject('os', { examDate: '2026-12-12', examTime: '09:30' });
  const dm = subject('dm', { examDate: '2026-12-06', examTime: '08:00' });
  const ec = subject('ec');
  const old = subject('old', { examDate: '2026-11-20' });
  const list = [
    { subject: os, topics: [topic('paging', 'os', 0)] },
    { subject: ec, topics: [topic('demand', 'ec', 0)] },
    { subject: old, topics: [topic('x', 'old', 0)] },
    {
      subject: dm,
      topics: [
        topic('logic', 'dm', 2, { lastOn: '2026-11-29' }),
        topic('graphs', 'dm', 1, { lastOn: '2026-11-28' }),
        topic('sets', 'dm', 1, { lastOn: '2026-11-20' }),
        topic('trees', 'dm', 1),
        topic('done', 'dm', 3),
      ],
    },
  ];

  it('puts the least ready topic of the nearest exam first, ties by longest untouched', () => {
    expect(studyNext(list, today).map((n) => n.topic.id)).toEqual(['trees', 'sets', 'graphs', 'logic', 'paging', 'demand', 'x']);
  });

  it('finds the nearest exam still ahead', () => {
    expect(nearestExam(list, today)?.subject.id).toBe('dm');
    expect(nearestExam(list, '2026-12-07')?.subject.id).toBe('os');
    expect(nearestExam(list, '2026-12-13')).toBeUndefined();
  });
});

describe('words', () => {
  it('counts down to the exam', () => {
    expect(countdown('2026-12-03', '08:00', '2026-11-30')).toBe('in 3 days, 08:00');
    expect(countdown('2026-11-30', undefined, '2026-11-30')).toBe('today');
    expect(countdown('2026-12-01', '10:00', '2026-11-30')).toBe('tomorrow, 10:00');
    expect(countdown('2026-11-28', undefined, '2026-11-30')).toBe('2 days ago');
  });
  it('says minutes and hours', () => {
    expect(minutesText(40)).toBe('40 min');
    expect(minutesText(125)).toBe('2 h 5 min');
    expect(minutesText(undefined)).toBe('0 min');
  });
});
