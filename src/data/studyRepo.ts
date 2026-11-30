/**
 * What he studies: subjects (a course or an exam, with its date) and their topics (how far he is with
 * each, and the minutes he put in). One row per subject and per topic, so his phone and laptop never
 * write over each other's work.
 */
import { db } from './db';
import { stamp } from './repo';
import type { StudySubject, StudyTopic } from './types';
import { nowIso } from '@/lib/dates';

export const SUBJECT_NAME_CHARS = 80;
export const SUBJECT_CODE_CHARS = 20;
export const TOPIC_NAME_CHARS = 80;
/** Topics one subject holds at most. */
export const TOPICS_MAX = 60;
/** Minutes one entry adds at most (ten hours). */
export const MINUTES_MAX = 600;
/** 0 not started, 1 read once, 2 revised, 3 exam ready. */
export const LEVEL_MAX = 3;

export interface SubjectDraft {
  name: string;
  code?: string;
  examDate?: string;
  examTime?: string;
  note?: string;
}

export interface SubjectWithTopics {
  subject: StudySubject;
  topics: StudyTopic[];
}

function clean(text: string, max: number): string {
  return text.trim().replace(/\s+/g, ' ').slice(0, max);
}

/** Lower case, letters and digits only: two names that differ only in case or marks are one. */
export function sameName(a: string, b: string): boolean {
  const plain = (s: string) => s.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return plain(a) === plain(b);
}

function dayOk(v: string | undefined): boolean {
  return v === undefined || /^\d{4}-\d{2}-\d{2}$/.test(v);
}

function timeOk(v: string | undefined): boolean {
  return v === undefined || /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
}

/** Topics in the order he gave them. */
export function byTopicOrder(a: StudyTopic, b: StudyTopic): number {
  return (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}

/** The nearest exam first, subjects with no exam after them, then by name. */
export function bySubjectOrder(a: StudySubject, b: StudySubject): number {
  const ka = a.examDate ? `0 ${a.examDate} ${a.examTime ?? '99:99'}` : '1';
  const kb = b.examDate ? `0 ${b.examDate} ${b.examTime ?? '99:99'}` : '1';
  return ka.localeCompare(kb) || (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name);
}

function level(n: number): number {
  return Math.min(LEVEL_MAX, Math.max(0, Math.round(n)));
}

export const studyRepo = {
  async addSubject(draft: SubjectDraft): Promise<StudySubject> {
    const name = clean(draft.name, SUBJECT_NAME_CHARS);
    if (!name) throw new Error('A subject needs a name.');
    if (!dayOk(draft.examDate)) throw new Error('The exam date is a day like 2026-12-12.');
    if (!timeOk(draft.examTime)) throw new Error('The exam time is HH:MM.');
    const code = draft.code ? clean(draft.code, SUBJECT_CODE_CHARS) : '';
    const note = draft.note?.trim().slice(0, 600);
    const row = stamp<StudySubject>({
      name,
      ...(code ? { code } : {}),
      ...(draft.examDate ? { examDate: draft.examDate } : {}),
      ...(draft.examDate && draft.examTime ? { examTime: draft.examTime } : {}),
      ...(note ? { note } : {}),
      sortOrder: await db.studySubjects.count(),
    });
    await db.studySubjects.put(row);
    return row;
  },

  /** Every subject, archived ones too, in no set order. */
  allSubjects(): Promise<StudySubject[]> {
    return db.studySubjects.toArray();
  },

  getSubject(id: string): Promise<StudySubject | undefined> {
    return db.studySubjects.get(id);
  },

  /** Change fields of one subject; `null` clears an optional one. Undefined when it is gone. */
  async updateSubject(
    id: string,
    changes: { name?: string; code?: string | null; examDate?: string | null; examTime?: string | null; note?: string | null },
  ): Promise<StudySubject | undefined> {
    if (changes.examDate && !dayOk(changes.examDate)) throw new Error('The exam date is a day like 2026-12-12.');
    if (changes.examTime && !timeOk(changes.examTime)) throw new Error('The exam time is HH:MM.');
    return db.transaction('rw', db.studySubjects, async () => {
      const row = await db.studySubjects.get(id);
      if (!row) return undefined;
      const next: StudySubject = { ...row, updatedAt: nowIso() };
      if (changes.name !== undefined) {
        const name = clean(changes.name, SUBJECT_NAME_CHARS);
        if (name) next.name = name;
      }
      const set = <K extends 'code' | 'examDate' | 'examTime' | 'note'>(key: K, value: string | null | undefined, max: number) => {
        if (value === undefined) return;
        const v = value === null ? '' : clean(value, max);
        if (v) next[key] = v;
        else delete next[key];
      };
      set('code', changes.code, SUBJECT_CODE_CHARS);
      set('examDate', changes.examDate, 10);
      set('examTime', changes.examTime, 5);
      set('note', changes.note, 600);
      if (!next.examDate) delete next.examTime;
      await db.studySubjects.put(next);
      return next;
    });
  },

  /** Put a subject away once it is over, or bring it back. Its topics stay. */
  async archiveSubject(id: string, archived = true): Promise<StudySubject | undefined> {
    return db.transaction('rw', db.studySubjects, async () => {
      const row = await db.studySubjects.get(id);
      if (!row) return undefined;
      const { archivedAt: _was, ...rest } = row;
      const next: StudySubject = archived ? { ...rest, archivedAt: row.archivedAt ?? nowIso(), updatedAt: nowIso() } : { ...rest, updatedAt: nowIso() };
      await db.studySubjects.put(next);
      return next;
    });
  },

  /** Minutes on the subject as a whole (no topic named). */
  async addSubjectMinutes(id: string, minutes: number, date: string): Promise<StudySubject | undefined> {
    const m = Math.round(minutes);
    if (!Number.isFinite(m) || m <= 0 || m > MINUTES_MAX) throw new Error(`Minutes are 1 to ${MINUTES_MAX}.`);
    return db.transaction('rw', db.studySubjects, async () => {
      const row = await db.studySubjects.get(id);
      if (!row) return undefined;
      const next: StudySubject = { ...row, minutes: (row.minutes ?? 0) + m, lastOn: date, updatedAt: nowIso() };
      await db.studySubjects.put(next);
      return next;
    });
  },

  /** Subjects with their topics: the nearest exam first. Archived ones only with `archived: true`. */
  async list(opts: { archived?: boolean } = {}): Promise<SubjectWithTopics[]> {
    const [subjects, topics] = await Promise.all([db.studySubjects.toArray(), db.studyTopics.toArray()]);
    return subjects
      .filter((s) => (opts.archived ? !!s.archivedAt : !s.archivedAt))
      .sort(bySubjectOrder)
      .map((subject) => ({ subject, topics: topics.filter((t) => t.subjectId === subject.id).sort(byTopicOrder) }));
  },

  async topicsOf(subjectId: string): Promise<StudyTopic[]> {
    return (await db.studyTopics.where('subjectId').equals(subjectId).toArray()).sort(byTopicOrder);
  },

  /** Adds the names the subject lacks (same name in any case counts as there), in order. Returns the new rows. */
  async addTopics(subjectId: string, names: readonly string[]): Promise<StudyTopic[]> {
    return db.transaction('rw', db.studySubjects, db.studyTopics, async () => {
      if (!(await db.studySubjects.get(subjectId))) throw new Error('That subject is not here any more.');
      const have = await db.studyTopics.where('subjectId').equals(subjectId).toArray();
      const added: StudyTopic[] = [];
      let order = have.reduce((m, t) => Math.max(m, (t.sortOrder ?? 0) + 1), 0);
      for (const raw of names) {
        const name = clean(raw, TOPIC_NAME_CHARS);
        if (!name) continue;
        if ([...have, ...added].some((t) => sameName(t.name, name))) continue;
        if (have.length + added.length >= TOPICS_MAX) break;
        const row = stamp<StudyTopic>({ subjectId, name, level: 0, sortOrder: order++ });
        await db.studyTopics.put(row);
        added.push(row);
      }
      return added;
    });
  },

  async getTopic(id: string): Promise<StudyTopic | undefined> {
    return db.studyTopics.get(id);
  },

  /** 0 not started, 1 read once, 2 revised, 3 exam ready. `date` marks it touched that day. */
  async setLevel(id: string, to: number, date?: string): Promise<StudyTopic | undefined> {
    if (!Number.isFinite(to)) throw new Error(`A level is 0 to ${LEVEL_MAX}.`);
    return db.transaction('rw', db.studyTopics, async () => {
      const row = await db.studyTopics.get(id);
      if (!row) return undefined;
      const next: StudyTopic = { ...row, level: level(to), ...(date ? { lastOn: date } : {}), updatedAt: nowIso() };
      await db.studyTopics.put(next);
      return next;
    });
  },

  async addMinutes(id: string, minutes: number, date: string): Promise<StudyTopic | undefined> {
    const m = Math.round(minutes);
    if (!Number.isFinite(m) || m <= 0 || m > MINUTES_MAX) throw new Error(`Minutes are 1 to ${MINUTES_MAX}.`);
    return db.transaction('rw', db.studyTopics, async () => {
      const row = await db.studyTopics.get(id);
      if (!row) return undefined;
      const next: StudyTopic = { ...row, minutes: (row.minutes ?? 0) + m, lastOn: date, updatedAt: nowIso() };
      await db.studyTopics.put(next);
      return next;
    });
  },

  async renameTopic(id: string, name: string): Promise<StudyTopic | undefined> {
    const n = clean(name, TOPIC_NAME_CHARS);
    if (!n) throw new Error('A topic needs a name.');
    return db.transaction('rw', db.studyTopics, async () => {
      const row = await db.studyTopics.get(id);
      if (!row) return undefined;
      const next: StudyTopic = { ...row, name: n, updatedAt: nowIso() };
      await db.studyTopics.put(next);
      return next;
    });
  },

  async removeTopic(id: string): Promise<void> {
    await db.studyTopics.delete(id);
  },

  /** Subjects still on with an exam on `today` or later, the nearest first, with their topics. */
  async nextExams(today: string): Promise<SubjectWithTopics[]> {
    return (await this.list()).filter((s) => !!s.subject.examDate && s.subject.examDate >= today);
  },
};
