/** How ready he is for each exam, and what to study next. Pure. */
import type { StudySubject, StudyTopic } from '@/data/types';
import { daysBetween } from '@/lib/dates';

export const LEVEL_WORDS = ['Not started', 'Read once', 'Revised', 'Exam ready'] as const;
/** Short words for the steps on a row. */
export const LEVEL_STEPS = ['None', 'Read', 'Revised', 'Ready'] as const;

export function levelWord(level: number): string {
  return LEVEL_WORDS[Math.min(3, Math.max(0, Math.round(level)))] ?? LEVEL_WORDS[0];
}

/** Mean topic level over 3, as a whole percentage; undefined with no topics. */
export function readiness(topics: readonly Pick<StudyTopic, 'level'>[]): number | undefined {
  if (!topics.length) return undefined;
  const mean = topics.reduce((a, t) => a + Math.min(3, Math.max(0, t.level || 0)), 0) / topics.length;
  return Math.round((mean / 3) * 100);
}

/** Least ready first; on a tie the one untouched longest (never touched first), then his order. */
export function byNeed(a: StudyTopic, b: StudyTopic): number {
  return a.level - b.level || (a.lastOn ?? '').localeCompare(b.lastOn ?? '') || (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name);
}

export interface SubjectTopics {
  subject: StudySubject;
  topics: StudyTopic[];
}

/** The subject whose exam is nearest, on or after today. */
export function nearestExam<T extends SubjectTopics>(subjects: readonly T[], today: string): T | undefined {
  return subjects
    .filter((s) => !s.subject.archivedAt && !!s.subject.examDate && s.subject.examDate >= today)
    .sort((a, b) => `${a.subject.examDate} ${a.subject.examTime ?? '99:99'}`.localeCompare(`${b.subject.examDate} ${b.subject.examTime ?? '99:99'}`))[0];
}

/**
 * What to study next: topics not yet exam ready, the nearest exam's first (least ready, then longest
 * untouched), then the other exams in date order, then subjects with no exam.
 */
export function studyNext(subjects: readonly SubjectTopics[], today: string): { subject: StudySubject; topic: StudyTopic }[] {
  const key = (s: StudySubject) => (s.examDate && s.examDate >= today ? `0 ${s.examDate} ${s.examTime ?? '99:99'}` : `1 ${s.name}`);
  return subjects
    .filter((s) => !s.subject.archivedAt)
    .slice()
    .sort((a, b) => key(a.subject).localeCompare(key(b.subject)))
    .flatMap((s) => s.topics.filter((t) => t.level < 3).sort(byNeed).map((topic) => ({ subject: s.subject, topic })));
}

/** "today, 08:00", "tomorrow", "in 3 days, 08:00", "2 days ago". */
export function countdown(examDate: string, examTime: string | undefined, today: string): string {
  const n = daysBetween(today, examDate);
  const when = n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 1 ? `in ${n} days` : n === -1 ? 'yesterday' : `${-n} days ago`;
  return examTime ? `${when}, ${examTime}` : when;
}

/** "40 min", "2 h 5 min". */
export function minutesText(m: number | undefined): string {
  const n = Math.max(0, Math.round(m ?? 0));
  if (n < 60) return `${n} min`;
  const h = Math.floor(n / 60);
  const r = n % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

/** Total minutes on a subject: its own and its topics'. */
export function subjectMinutes(s: SubjectTopics): number {
  return (s.subject.minutes ?? 0) + s.topics.reduce((a, t) => a + (t.minutes ?? 0), 0);
}
