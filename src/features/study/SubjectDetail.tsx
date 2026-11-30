import { useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { TOPIC_NAME_CHARS, studyRepo, type SubjectWithTopics } from '@/data/studyRepo';
import { useVoiceSession } from '@/features/console/sessionContext';
import { BackLink, Button, TextInput } from '@/ui/primitives';
import { AddLine } from './AddLine';
import { useSubject, useToday } from './queries';
import { countdown, minutesText, subjectMinutes } from './readiness';
import { ReadyBar, examText } from './StudyList';
import { TopicRow } from './TopicRow';

/** What "Ask Claude what to study" says on one subject. */
export function askFor(name: string): string {
  return `What should I study today for ${name}? Start from the topics I am least ready for.`;
}

const H2 = 'm-0 font-display text-[17px] font-semibold leading-tight';

/** The exam's day and time, fixed by hand. */
function ExamForm({ s }: { s: SubjectWithTopics }) {
  const [date, setDate] = useState(s.subject.examDate ?? '');
  const [time, setTime] = useState(s.subject.examTime ?? '');
  useEffect(() => {
    setDate(s.subject.examDate ?? '');
    setTime(s.subject.examTime ?? '');
  }, [s.subject.examDate, s.subject.examTime]);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    await studyRepo.updateSubject(s.subject.id, { examDate: date || null, examTime: date && time ? time : null });
  };
  const changed = date !== (s.subject.examDate ?? '') || time !== (s.subject.examTime ?? '');
  return (
    <form onSubmit={(e) => void save(e)} className="flex flex-wrap items-end gap-2" aria-label="Exam date">
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] text-ash">Exam day</span>
        <TextInput type="date" className="w-[11rem]" value={date} onChange={(e) => setDate(e.target.value)} data-testid="exam-date" />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] text-ash">Time</span>
        <TextInput type="time" className="w-[8rem]" value={time} disabled={!date} onChange={(e) => setTime(e.target.value)} data-testid="exam-time" />
      </label>
      {changed ? (
        <Button variant="outline" type="submit" data-testid="exam-save">
          Save
        </Button>
      ) : null}
    </form>
  );
}

/** `/study/:id`: one subject: its exam, readiness, every topic with its level steps, and adding topics by hand. */
export function SubjectDetail() {
  const { id } = useParams();
  const s = useSubject(id);
  const today = useToday();
  const session = useVoiceSession();
  const exam = s?.subject.examDate;
  useShellBar(s?.subject.name ?? 'Subject', exam && exam >= today ? `Exam ${countdown(exam, undefined, today)}` : '');
  if (s === undefined) return <Page>{null}</Page>;
  if (s === null) {
    return (
      <Page>
        <BackLink to="/study">All subjects</BackLink>
        <p className="m-0 text-ash" data-testid="subject-missing">
          This subject is not here any more.
        </p>
      </Page>
    );
  }
  const { subject, topics } = s;
  return (
    <Page>
      <BackLink to="/study">All subjects</BackLink>
      <div className="flex flex-col gap-3" data-testid="subject-page">
        <section aria-label={subject.name} className="tile flex flex-col gap-2 p-4 lg:p-5" data-testid="subject-head">
          <h2 className="m-0 font-display text-[22px] font-semibold leading-tight">
            {subject.name}
            {subject.code ? <span className="font-normal text-ash"> {subject.code}</span> : null}
          </h2>
          <p className="m-0 text-[13px] text-ash">
            {examText(subject)}
            {exam ? `, ${countdown(exam, undefined, today)}` : ''}
            {subject.archivedAt ? ', put away' : ''}
          </p>
          <ReadyBar topics={topics} name={subject.name} />
          <p className="m-0 text-[13px] text-ash">{minutesText(subjectMinutes(s))} logged</p>
          <ExamForm s={s} />
          <div className="flex flex-wrap items-center gap-x-5 pt-1">
            {session?.online ? (
              <Button type="button" onClick={() => session.ask(askFor(subject.name))} data-testid="subject-ask">
                Ask Claude what to study
              </Button>
            ) : null}
            <Button variant="text" type="button" className="min-h-11" onClick={() => void studyRepo.archiveSubject(subject.id, !subject.archivedAt)} data-testid="subject-archive">
              {subject.archivedAt ? 'Bring it back' : 'Put away, it is over'}
            </Button>
          </div>
        </section>

        <section aria-label="Topics" className="tile flex flex-col gap-1 p-4 lg:p-5" data-testid="subject-topics">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className={H2}>Topics</h2>
            <span className="text-[13px] text-ash">{topics.length}</span>
          </div>
          {topics.length ? (
            <ul className="m-0 flex list-none flex-col p-0">
              {topics.map((t) => (
                <TopicRow key={t.id} topic={t} today={today} editable />
              ))}
            </ul>
          ) : (
            <p className="m-0 text-[13px] text-ash">Say the units to Claude, paste the syllabus, or add them here.</p>
          )}
          <AddLine label="Add a topic" placeholder="Add a topic" max={TOPIC_NAME_CHARS} onAdd={(name) => studyRepo.addTopics(subject.id, [name])} testId="add-topic" />
        </section>
      </div>
    </Page>
  );
}
