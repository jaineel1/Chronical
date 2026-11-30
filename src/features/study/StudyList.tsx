import { Link } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { SUBJECT_NAME_CHARS, studyRepo, type SubjectWithTopics } from '@/data/studyRepo';
import { useVoiceSession } from '@/features/console/sessionContext';
import { dayName } from '@/features/trackers/lib/format';
import { Bar, Button, Tile } from '@/ui/primitives';
import { AddLine } from './AddLine';
import { useArchivedSubjects, useSubjects, useToday } from './queries';
import { countdown, minutesText, nearestExam, readiness, studyNext, subjectMinutes } from './readiness';
import { TopicRow } from './TopicRow';

/** What "Ask Claude what to study today" says. */
export const ASK_TODAY = 'What should I study today? Start from my nearest exam and the topics I am least ready for.';

/** "Sun 6 Dec, 08:00" or "No exam date". */
export function examText(s: SubjectWithTopics['subject']): string {
  return s.examDate ? `${dayName(s.examDate)}${s.examTime ? `, ${s.examTime}` : ''}` : 'No exam date';
}

export function ReadyBar({ topics, name }: { topics: SubjectWithTopics['topics']; name: string }) {
  const r = readiness(topics);
  if (r === undefined) return <span className="text-[13px] text-ash">No topics yet</span>;
  return (
    <span className="flex items-center gap-3">
      <Bar value={r} max={100} label={`${name}: ${r}% ready`} className="text-chalk" />
      <span className="w-[5.5rem] shrink-0 text-right text-[13px] text-ash">{r}% ready</span>
    </span>
  );
}

function SubjectLink({ s, today }: { s: SubjectWithTopics; today: string }) {
  const exam = s.subject.examDate && s.subject.examDate >= today ? countdown(s.subject.examDate, s.subject.examTime, today) : s.subject.examDate ? `exam was ${dayName(s.subject.examDate)}` : 'no exam date';
  return (
    <li className="border-t border-line first:border-t-0">
      <Link to={`/study/${s.subject.id}`} className="flex min-h-11 flex-col gap-1.5 py-2.5 text-chalk no-underline hover:text-chalk" data-testid="subject-row">
        <span className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 font-medium leading-snug">
            {s.subject.name}
            {s.subject.code ? <span className="font-normal text-ash"> {s.subject.code}</span> : null}
          </span>
          <span className="shrink-0 text-[13px] text-ash">{exam}</span>
        </span>
        <ReadyBar topics={s.topics} name={s.subject.name} />
        <span className="text-[13px] text-ash">
          {s.topics.length} {s.topics.length === 1 ? 'topic' : 'topics'}, {minutesText(subjectMinutes(s))} logged
        </span>
      </Link>
    </li>
  );
}

/** `/study`: the nearest exam first with what to study next, then every subject with its readiness. No model call. */
export function StudyList() {
  const today = useToday();
  const subjects = useSubjects();
  const archived = useArchivedSubjects();
  const session = useVoiceSession();
  const near = subjects ? nearestExam(subjects, today) : undefined;
  useShellBar('Study', near?.subject.examDate ? `Next exam ${countdown(near.subject.examDate, undefined, today)}` : '');
  if (subjects === undefined) return <Page>{null}</Page>;
  const next = near ? studyNext([near], today).slice(0, 3) : [];
  const canAsk = !!session?.online;

  return (
    <Page>
      <div className="flex flex-col gap-3" data-testid="study-page">
        {near && near.subject.examDate ? (
          <Tile title="Next exam" note={examText(near.subject)} data-testid="study-next-exam">
            <Link to={`/study/${near.subject.id}`} className="link self-start font-display text-[22px] font-semibold leading-tight">
              {near.subject.name}
            </Link>
            <p className="figure m-0 text-[34px] leading-none" data-testid="study-countdown">
              {countdown(near.subject.examDate, near.subject.examTime, today)}
            </p>
            <ReadyBar topics={near.topics} name={near.subject.name} />
            {next.length ? (
              <>
                <h2 className="m-0 pt-2 text-[13px] font-normal text-ash">Least ready</h2>
                <ul className="m-0 flex list-none flex-col p-0" data-testid="study-next">
                  {next.map(({ topic }) => (
                    <TopicRow key={topic.id} topic={topic} today={today} />
                  ))}
                </ul>
              </>
            ) : near.topics.length ? (
              <p className="m-0 text-[13px] text-ash">Every topic is exam ready.</p>
            ) : (
              <p className="m-0 text-[13px] text-ash">Tell Claude the units of {near.subject.name}, or open it to add them.</p>
            )}
            {canAsk ? (
              <div className="pt-1">
                <Button type="button" onClick={() => session.ask(ASK_TODAY)} data-testid="study-ask">
                  Ask Claude what to study today
                </Button>
              </div>
            ) : null}
          </Tile>
        ) : null}

        <Tile title="Subjects" note={subjects.length ? `${subjects.length}` : undefined} data-testid="study-subjects">
          {subjects.length ? (
            <ul className="m-0 flex list-none flex-col p-0">
              {subjects.map((s) => (
                <SubjectLink key={s.subject.id} s={s} today={today} />
              ))}
            </ul>
          ) : (
            <p className="m-0 max-w-[60ch] text-ash" data-testid="study-empty">
              Tell Claude your subjects, exam dates and units, for example "OS mid-sem on 12 Dec at 9:30, units: processes, scheduling, paging". Or add one here.
            </p>
          )}
          {!near && canAsk && subjects.length ? (
            <div className="pt-1">
              <Button type="button" onClick={() => session.ask(ASK_TODAY)} data-testid="study-ask">
                Ask Claude what to study today
              </Button>
            </div>
          ) : null}
          <AddLine label="Add a subject" placeholder="Add a subject" max={SUBJECT_NAME_CHARS} onAdd={(name) => studyRepo.addSubject({ name })} testId="add-subject" />
        </Tile>

        {archived?.length ? (
          <Tile data-testid="study-archived">
            <details>
              <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
                <span className="font-display text-[17px] font-semibold">Put away</span>
                <span className="text-[13px] text-ash">{archived.length}</span>
              </summary>
              <ul className="m-0 flex list-none flex-col p-0">
                {archived.map((s) => (
                  <li key={s.subject.id} className="flex items-center justify-between gap-3 border-t border-line first:border-t-0">
                    <span className="py-2 text-ash">{s.subject.name}</span>
                    <Button variant="text" type="button" className="min-h-11" onClick={() => void studyRepo.archiveSubject(s.subject.id, false)} aria-label={`Bring back ${s.subject.name}`}>
                      Bring back
                    </Button>
                  </li>
                ))}
              </ul>
            </details>
          </Tile>
        ) : null}
      </div>
    </Page>
  );
}
