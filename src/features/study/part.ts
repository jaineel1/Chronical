/**
 * Study, as Claude sees it: subjects and their topics filed from what he says (`plan.subjects`), work
 * he did (`log.study`), a look at where he stands, and the exams of the next three weeks in every prompt.
 * Levels move only when he says how far he is; topics come only from him or his material.
 */
import { datedRepo } from '@/data/datedRepo';
import { LEVEL_MAX, MINUTES_MAX, studyRepo, type SubjectWithTopics } from '@/data/studyRepo';
import type { StudySubject } from '@/data/types';
import type { AssistantPart, PartRun } from '@/features/console/partTypes';
import { matchName } from '@/features/console/match';
import { dayKeyOf, given, list, obj, ranged, str, strings, type Raw } from '@/features/console/raw';
import { dayName } from '@/features/trackers/lib/format';
import { addDays, daysBetween } from '@/lib/dates';
import { byNeed, countdown, levelWord, minutesText, nearestExam, readiness, subjectMinutes } from './readiness';

/** Entries one call carries at most, per field. */
export const MAX_ENTRIES = 12;
/** Topics one subject entry may add. */
export const MAX_TOPICS_PER_CALL = 40;
/** Days ahead the context looks for exams. */
export const CONTEXT_DAYS = 21;
export const CONTEXT_MAX = 600;

const LEVEL_SAID: Record<string, number> = {
  'not started': 0,
  none: 0,
  read: 1,
  'read once': 1,
  revised: 2,
  ready: 3,
  'exam ready': 3,
};

/** 0 to 3, or the words of a step. */
export function levelOf(v: unknown): number | undefined {
  if (typeof v === 'string' && LEVEL_SAID[v.trim().toLowerCase()] !== undefined) return LEVEL_SAID[v.trim().toLowerCase()];
  const n = ranged(v, 0, LEVEL_MAX);
  return n === undefined ? undefined : Math.round(n);
}

function clears(v: unknown): boolean {
  return typeof v === 'string' && ['none', 'clear', 'no exam'].includes(v.trim().toLowerCase());
}

function timeOf(v: unknown): string | undefined {
  const s = str(v, 8);
  const m = s?.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return undefined;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? `${String(h).padStart(2, '0')}:${m[2]}` : undefined;
}

/** A subject by spoken name: running ones first, then those put away. */
function findSubject(all: StudySubject[], name: string): { kind: 'one'; item: StudySubject } | { kind: 'many'; names: string[] } | { kind: 'none' } {
  const nameOrCode = (s: StudySubject) => s.name;
  const live = matchName(all.filter((s) => !s.archivedAt), nameOrCode, name);
  if (live.kind !== 'none') return live;
  const said = name.trim().toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const initials = (s: StudySubject) => s.name.split(/\s+/).filter((w) => /^\p{L}/u.test(w) && !['and', 'of', 'the'].includes(w.toLowerCase())).map((w) => w[0]!.toLowerCase()).join('');
  const short = all.filter((s) => !s.archivedAt && ((s.code && s.code.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') === said) || (said.length >= 2 && initials(s) === said)));
  if (short.length === 1) return { kind: 'one', item: short[0]! };
  if (short.length > 1) return { kind: 'many', names: short.map((s) => s.name).sort((a, b) => a.localeCompare(b)) };
  return matchName(all.filter((s) => !!s.archivedAt), nameOrCode, name);
}

async function examInComingUp(subject: StudySubject): Promise<boolean> {
  if (!subject.examDate) return false;
  const items = await datedRepo.list({ from: subject.examDate, to: subject.examDate, open: true });
  return matchName(items, (i) => i.text, subject.name).kind !== 'none' || (!!subject.code && items.some((i) => i.text.toLowerCase().includes(subject.code!.toLowerCase())));
}

async function runSubjects(input: Raw, run: PartRun): Promise<void> {
  if (!given(input.subjects)) return;
  const entries = list(input.subjects);
  if (!entries.length) {
    run.problem('subjects is a list of objects, each with a name; nothing was filed.');
    return;
  }
  if (entries.length > MAX_ENTRIES) run.problem(`subjects takes at most ${MAX_ENTRIES} entries a call; the first ${MAX_ENTRIES} were read.`);
  for (const e of entries.slice(0, MAX_ENTRIES)) {
    const name = str(e.name, 80);
    if (!name) {
      run.problem('A subject entry had no name; it was skipped.');
      continue;
    }
    const code = str(e.code, 20);
    let examDate: string | null | undefined;
    if (given(e.examDate)) {
      examDate = clears(e.examDate) ? null : dayKeyOf(e.examDate, run.date);
      if (examDate === undefined) run.problem(`The exam date ${String(e.examDate).slice(0, 20)} for ${name} is not a day (YYYY-MM-DD); the date was left as it was.`);
    }
    let examTime: string | null | undefined;
    if (given(e.examTime)) {
      examTime = clears(e.examTime) ? null : timeOf(e.examTime);
      if (examTime === undefined) run.problem(`The exam time ${String(e.examTime).slice(0, 10)} for ${name} is not HH:MM; the time was left as it was.`);
    }
    const topics = strings(e.topics, 80);
    if (topics.length > MAX_TOPICS_PER_CALL) run.problem(`${name}: at most ${MAX_TOPICS_PER_CALL} topics a call; the first ${MAX_TOPICS_PER_CALL} were read.`);

    const all = await studyRepo.allSubjects();
    const found = findSubject(all, name);
    if (found.kind === 'many') {
      run.problem(`"${name}" could be ${found.names.join(' or ')}; ask him which, nothing was changed for it.`);
      continue;
    }
    let subject: StudySubject;
    let isNew = false;
    if (found.kind === 'one') {
      subject = found.item;
      if (subject.archivedAt) subject = (await studyRepo.archiveSubject(subject.id, false)) ?? subject;
      const changes: Parameters<typeof studyRepo.updateSubject>[1] = {};
      if (code) changes.code = code;
      if (examDate !== undefined) changes.examDate = examDate;
      if (examTime !== undefined) changes.examTime = examTime;
      if (Object.keys(changes).length) subject = (await studyRepo.updateSubject(subject.id, changes)) ?? subject;
    } else {
      subject = await studyRepo.addSubject({ name, code, examDate: examDate ?? undefined, examTime: examDate ? (examTime ?? undefined) : undefined });
      isNew = true;
    }
    if (examTime && !subject.examDate) run.problem(`${subject.name} has no exam date, so the time ${examTime} was not kept; ask for the day.`);
    const added = topics.length ? await studyRepo.addTopics(subject.id, topics.slice(0, MAX_TOPICS_PER_CALL)) : [];

    const bits: string[] = [];
    if (examDate !== undefined) {
      if (subject.examDate) {
        const inList = await examInComingUp(subject);
        bits.push(`exam ${dayName(subject.examDate)}${subject.examTime ? ` ${subject.examTime}` : ''} (${inList ? 'Coming up has it' : 'not in Coming up yet'})`);
      } else bits.push('no exam date');
    }
    if (code) bits.push(code);
    if (topics.length) bits.push(added.length ? `${added.length} new ${added.length === 1 ? 'topic' : 'topics'}` : 'topics already there');
    run.keep(`${isNew ? 'New subject: ' : ''}${subject.name}${bits.length ? `, ${bits.join(', ')}` : ''}`);
  }
}

async function runStudy(input: Raw, run: PartRun): Promise<void> {
  if (!given(input.study)) return;
  const entries = Array.isArray(input.study) ? list(input.study) : obj(input.study) ? [obj(input.study)!] : [];
  if (!entries.length) {
    run.problem('study is a list of objects with subject, and topic, minutes or level; nothing was logged.');
    return;
  }
  if (entries.length > MAX_ENTRIES) run.problem(`study takes at most ${MAX_ENTRIES} entries a call; the first ${MAX_ENTRIES} were read.`);
  const subjects = await studyRepo.list();
  const archived = await studyRepo.list({ archived: true });
  const allSubjects = [...subjects, ...archived];
  for (const e of entries.slice(0, MAX_ENTRIES)) {
    const subjectName = str(e.subject, 80);
    if (!subjectName) {
      run.problem('A study entry had no subject; it was skipped.');
      continue;
    }
    const found = findSubject(
      allSubjects.map((s) => s.subject),
      subjectName,
    );
    if (found.kind === 'many') {
      run.problem(`"${subjectName}" could be ${found.names.join(' or ')}; ask him which, nothing was logged for it.`);
      continue;
    }
    if (found.kind === 'none') {
      const names = subjects.map((s) => s.subject.name).slice(0, 8);
      run.problem(`No subject called "${subjectName}"${names.length ? ` (there are: ${names.join(', ')})` : ''}. File it with plan subjects first if he studies it; nothing was logged.`);
      continue;
    }
    const subject = found.item;
    let minutes: number | undefined;
    if (given(e.minutes)) {
      const m = ranged(e.minutes, 1, MINUTES_MAX);
      if (m === undefined) run.problem(`Minutes are 1 to ${MINUTES_MAX}; ${String(e.minutes).slice(0, 12)} for ${subject.name} was left out.`);
      else minutes = Math.round(m);
    }
    let level: number | undefined;
    if (given(e.level)) {
      level = levelOf(e.level);
      if (level === undefined) run.problem(`A level is 0 (not started), 1 (read once), 2 (revised) or 3 (exam ready); ${String(e.level).slice(0, 12)} was left out.`);
    }
    const topicName = str(e.topic, 80);
    if (minutes === undefined && level === undefined) {
      if (given(e.minutes) || given(e.level)) continue;
      run.problem(`A study entry for ${subject.name} needs minutes or a level he said; nothing was logged.`);
      continue;
    }
    if (!topicName) {
      if (level !== undefined) run.problem(`A level belongs to a topic; say which topic of ${subject.name}. The level was not kept.`);
      if (minutes !== undefined) {
        await studyRepo.addSubjectMinutes(subject.id, minutes, run.date);
        run.keep(`${subject.name}: ${minutesText(minutes)}`);
      }
      continue;
    }
    const topics = await studyRepo.topicsOf(subject.id);
    const match = matchName(topics, (t) => t.name, topicName);
    if (match.kind === 'many') {
      run.problem(`"${topicName}" in ${subject.name} could be ${match.names.join(' or ')}; ask him which, nothing was logged for it.`);
      continue;
    }
    let topic = match.kind === 'one' ? match.item : (await studyRepo.addTopics(subject.id, [topicName]))[0];
    const isNew = match.kind === 'none';
    if (!topic) {
      run.problem(`${subject.name} holds no more topics; nothing was logged for ${topicName}.`);
      continue;
    }
    if (minutes !== undefined) topic = (await studyRepo.addMinutes(topic.id, minutes, run.date)) ?? topic;
    if (level !== undefined) topic = (await studyRepo.setLevel(topic.id, level, run.date)) ?? topic;
    const bits = [minutes !== undefined ? minutesText(minutes) : '', level !== undefined ? levelWord(topic.level).toLowerCase() : ''].filter(Boolean);
    run.keep(`${subject.name}, ${isNew ? 'new topic ' : ''}${topic.name}: ${bits.join(', ')}`);
  }
}

function topicLine(t: SubjectWithTopics['topics'][number], today: string): string {
  const touched = t.lastOn ? `last ${daysBetween(t.lastOn, today) === 0 ? 'today' : `${daysBetween(t.lastOn, today)}d ago`}` : 'never touched';
  return `${t.name} (${levelWord(t.level).toLowerCase()}, ${touched})`;
}

function subjectHead(s: SubjectWithTopics, today: string): string {
  const r = readiness(s.topics);
  const exam = s.subject.examDate ? `exam ${dayName(s.subject.examDate)}${s.subject.examTime ? ` ${s.subject.examTime}` : ''}, ${countdown(s.subject.examDate, undefined, today)}` : 'no exam date';
  return `${s.subject.name}${s.subject.code ? ` (${s.subject.code})` : ''}: ${exam}, ready ${r === undefined ? 'unknown (no topics)' : `${r}%`}, ${minutesText(subjectMinutes(s))} logged`;
}

async function lookStudy(input: Raw, at: { date: string }): Promise<string> {
  const live = await studyRepo.list();
  const name = str(input.name, 80);
  if (name) {
    const found = findSubject([...live, ...(await studyRepo.list({ archived: true }))].map((s) => s.subject), name);
    if (found.kind === 'many') throw new Error(`"${name}" could be ${found.names.join(' or ')}; say which.`);
    if (found.kind === 'none') throw new Error(`No subject called "${name}".${live.length ? ` There are: ${live.map((s) => s.subject.name).join(', ')}.` : ''}`);
    const s = { subject: found.item, topics: await studyRepo.topicsOf(found.item.id) };
    return [
      subjectHead(s, at.date) + (s.subject.archivedAt ? ' (put away)' : ''),
      ...s.topics.map((t) => `- ${t.name}: ${t.level} ${levelWord(t.level).toLowerCase()}, ${minutesText(t.minutes)}, ${t.lastOn ? `last ${dayName(t.lastOn)}` : 'never touched'}`),
      s.topics.length ? '' : 'No topics yet.',
    ]
      .filter(Boolean)
      .join('\n');
  }
  if (!live.length) return 'No subjects yet.';
  return live
    .map((s) => {
      const next = s.topics.filter((t) => t.level < 3).sort(byNeed).slice(0, 3);
      return `- ${subjectHead(s, at.date)}; ${s.topics.length} topics${next.length ? `; least ready: ${next.map((t) => t.name).join(', ')}` : ''}`;
    })
    .join('\n');
}

/** Exams of the next 21 days with days left and readiness, and the three least ready topics of the nearest. */
export async function studyContext(at: { date: string; now: Date }): Promise<string | undefined> {
  const exams = (await studyRepo.nextExams(at.date)).filter((s) => s.subject.examDate! <= addDays(at.date, CONTEXT_DAYS));
  if (!exams.length) return undefined;
  const lines = ['## Exams ahead'];
  for (const s of exams.slice(0, 5)) {
    const r = readiness(s.topics);
    lines.push(`- ${s.subject.name}: ${dayName(s.subject.examDate!)}${s.subject.examTime ? ` ${s.subject.examTime}` : ''}, ${countdown(s.subject.examDate!, undefined, at.date)}, ready ${r === undefined ? '? (no topics)' : `${r}%`}`);
  }
  const near = nearestExam(exams, at.date);
  const weak = near ? near.topics.filter((t) => t.level < 3).sort(byNeed).slice(0, 3) : [];
  if (near && weak.length) lines.push(`Least ready for ${near.subject.name}: ${weak.map((t) => topicLine(t, at.date)).join('; ')}.`);
  return lines.join('\n').slice(0, CONTEXT_MAX);
}

/** What is open on the Study screen. */
export async function studyNote(pathname: string, at: { date: string }): Promise<string | undefined> {
  const id = pathname.split(/[?#]/)[0]!.replace(/\/+$/, '').split('/study/')[1];
  if (id) {
    const subject = await studyRepo.getSubject(decodeURIComponent(id));
    if (!subject) return undefined;
    return `He has ${subjectHead({ subject, topics: await studyRepo.topicsOf(subject.id) }, at.date)} open.`;
  }
  const near = nearestExam(await studyRepo.list(), at.date);
  return near ? `He is on the list of subjects; nearest exam ${subjectHead(near, at.date)}.` : 'He is on the list of subjects; no exam date is set.';
}

export const STUDY_RULES =
  "When he names subjects, exams or units (or shares a syllabus), file them with plan subjects. An exam date he gives is also what Coming up shows: when a subject gets an exam date, also check Coming up for an item of the same name and day (the kept line says), and do not make a second one. Never invent topics he or his material did not name. Log study with minutes; move a level only when he says how far he is. To say what to study, start from the least ready topic of the nearest exam.";

export const STUDY_SPACE_RULES =
  'He is on the Study screen. Answer about his subjects, exams and topics. Asked what to study today: name one to three topics, least ready of the nearest exam first, with minutes for each that fit what is left of his day, and say why in a few words. Plan the blocks only if he says yes. Keep it short and concrete; numbers over adjectives.';

export const studyPart: AssistantPart = {
  id: 'study',
  shelf: { label: 'Study', path: '/study' },
  fields: {
    plan: {
      subjects: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            code: { type: 'string' },
            examDate: { type: 'string' },
            examTime: { type: 'string' },
            topics: { type: 'array', items: { type: 'string' } },
          },
        },
      },
    },
    log: { study: { type: 'array', items: { type: 'object' } } },
  },
  run: { plan: runSubjects, log: runStudy },
  looks: { study: lookStudy },
  screens: { study: { path: '/study', label: 'Study' } },
  describe: {
    log: 'study logs minutes on a subject or topic, and a level he says.',
    look: 'study: subjects, exams, readiness and topics (name for one).',
  },
  toolNotes:
    "plan: subjects [{name, code, examDate, examTime, topics}] creates or updates a subject by name; examDate 'YYYY-MM-DD' ('none' clears), examTime 'HH:MM'; topics adds the names it lacks. log: study [{subject, topic, minutes, level}] adds minutes to a topic (or the subject); level 0 not started, 1 read once, 2 revised, 3 exam ready. look with what study (name for one subject).",
  rules: { title: 'Study', body: STUDY_RULES },
  context: studyContext,
  space: { path: '/study', label: 'the Study screen', rules: STUDY_SPACE_RULES, note: studyNote },
  examples: {
    setup: async () => {
      const s = await studyRepo.addSubject({ name: 'Operating systems' });
      await studyRepo.addTopics(s.id, ['Paging']);
    },
    plan: { subjects: [{ name: 'Operating systems', code: 'CS301', examDate: '2026-12-12', examTime: '09:30', topics: ['Paging', 'Scheduling'] }] },
    log: { study: [{ subject: 'Operating systems', topic: 'Paging', minutes: 40, level: 1 }] },
    looks: [{ what: 'study' }, { what: 'study', name: 'Operating systems' }],
  },
};
