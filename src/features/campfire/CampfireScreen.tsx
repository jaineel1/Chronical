import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { useDayLog, useProfile, useRoutinesForDate, type RoutineWithLog } from '@/data/hooks';
import { dayLogRepo } from '@/data/repo';
import type { Book, DayLog, Profile } from '@/data/types';
import { isHosted } from '@/lib/claude/host';
import { DEFAULT_ROLLOVER_HOUR, addDays, todayKey, weekdayOf } from '@/lib/dates';
import { clockTime, dayNoFor } from '@/lib/game/calendar';
import { planClose, summariseNightWarnings } from '@/lib/game/streaks';
import { MODEL_LABEL } from '@/lib/prompt/shared';
import { PromptHandoff } from '@/ui/PromptHandoff';
import { ExtrasSection } from './ExtrasSection';
import { Chip, Section, SectionHeader } from '@/ui/primitives';
import { FireScene } from './FireScene';
import { IntakeSection } from './IntakeSection';
import { LifeFeed } from './LifeFeed';
import { MealsSection } from './MealsSection';
import { acceptReply, sendNight, type SendContext } from './nightFlow';
import { NumbersSection } from './NumbersSection';
import { LineInput, TextButton, TextLink, useNow } from './parts';
import { useFoods, useKnownNouns, useMeals, useNightlyPrompt, useReadingBooks, useRoutineLogs } from './queries';
import { questionsFor } from './questions';
import { RantSection } from './RantSection';
import { ReviewPanel } from './ReviewPanel';
import { RoutinesSection } from './RoutinesSection';

/** /campfire: tonight's log, the hand-off to Claude, and the weekly and monthly reviews (?view=weekly|monthly). */
export function CampfireScreen() {
  const profile = useProfile();
  const now = useNow();
  const [params, setParams] = useSearchParams();
  const view = params.get('view');
  const review = view === 'weekly' || view === 'monthly' ? view : null;
  const rollover = profile?.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const today = todayKey(rollover, now);
  // ?day=yesterday fills in last night when it was missed. Not offered before the game's first night.
  const hasYesterday = !!profile && dayNoFor(profile.startedAt, addDays(today, -1), rollover) >= 1;
  const past = !review && hasYesterday && params.get('day') === 'yesterday';
  const date = past ? addDays(today, -1) : today;
  const night = profile ? dayNoFor(profile.startedAt, date, rollover) : undefined;
  const title = review === 'weekly' ? 'Weekly review' : review === 'monthly' ? 'Monthly digest' : 'Campfire';
  useShellBar(title, night !== undefined ? (past ? `Night ${night}, yesterday` : `Night ${night}, ${clockTime(now)}`) : undefined);

  if (!profile || night === undefined) return <Page>{null}</Page>;
  // Keyed so a new night (4 AM rollover) or a different review starts with fresh state.
  if (review) return <ReviewPanel key={`${review}-${today}`} kind={review} date={today} onBack={() => setParams({})} />;
  return (
    <NightLog
      key={date}
      date={date}
      night={night}
      past={past}
      profile={profile}
      dayPicker={hasYesterday ? <DayPicker past={past} onPick={(p) => setParams(p ? { day: 'yesterday' } : {})} /> : null}
      onReview={(kind) => setParams({ view: kind })}
    />
  );
}

/** Tonight or yesterday: the one switch for logging a missed night. */
function DayPicker({ past, onPick }: { past: boolean; onPick: (past: boolean) => void }) {
  return (
    <div role="group" aria-label="Which night" className="flex gap-2">
      <Chip active={!past} onClick={() => onPick(false)}>
        Tonight
      </Chip>
      <Chip active={past} onClick={() => onPick(true)}>
        Yesterday
      </Chip>
    </div>
  );
}

/** Items the fire counts: each scheduled routine, the four numbers, a meal, the felt line, the lesson. */
export function countLogged(scheduled: RoutineWithLog[], log: DayLog | null, meals: number): { logged: number; total: number } {
  const items = [
    ...scheduled.map((r) => !!r.log?.done),
    typeof log?.weightKg === 'number',
    typeof log?.sleepHours === 'number',
    typeof log?.mood === 'number',
    typeof log?.screenMin === 'number',
    meals > 0,
    !!log?.feltLine?.trim(),
    !!log?.lessonApplied?.trim(),
  ];
  return { logged: items.filter(Boolean).length, total: items.length };
}

function NightLog({
  date,
  night,
  past,
  profile,
  dayPicker,
  onReview,
}: {
  date: string;
  night: number;
  /** The night is yesterday's, filled in late. */
  past: boolean;
  profile: Profile;
  dayPicker: ReactNode;
  onReview: (kind: 'weekly' | 'monthly') => void;
}) {
  const log = useDayLog(date);
  const yesterday = useDayLog(addDays(date, -1));
  const routines = useRoutinesForDate(date);
  const logs = useRoutineLogs();
  const meals = useMeals(date);
  const foods = useFoods();
  const books = useReadingBooks();
  const promptMd = useNightlyPrompt(date);
  const nouns = useKnownNouns();
  // Open the form unless the letter is already in when the screen opens; a paste made here keeps it open.
  const [editing, setEditing] = useState<boolean | null>(null);
  const [sendError, setSendError] = useState<string>();
  useEffect(() => {
    if (editing === null && log !== undefined) setEditing(!log?.briefMd);
  }, [editing, log]);

  const closed = !!log?.closedAt;
  const notes = useMemo(() => {
    if (!closed || !routines || !logs) return [];
    const plan = planClose(
      routines.map((r) => r.routine),
      logs,
      date,
      profile.settings.rolloverHour,
    );
    return summariseNightWarnings(plan.warnings);
  }, [closed, routines, logs, date, profile.settings.rolloverHour]);

  if (log === undefined || yesterday === undefined || !routines || !logs || !meals || !foods || !books || editing === null) return <Page>{null}</Page>;

  const scheduled = routines.filter((r) => r.scheduledToday);
  const { logged, total } = countLogged(scheduled, log, meals.length);
  const deep = profile.settings.deepMode;
  const ctx: SendContext = { promptMd: promptMd ?? '', model: deep ? MODEL_LABEL.deep : MODEL_LABEL.nightly, kind: deep ? 'deep' : 'nightly' };

  return (
    <Page wide>
      <div className="flex flex-col gap-3 lg:max-w-[760px]">
      {dayPicker}
      <FireScene logged={logged} total={total} />
      {log?.briefMd ? <LetterIn past={past} editing={editing} summary={log.summaryMd} rantReply={editing ? undefined : log.rantReplyMd} onEdit={() => setEditing(true)} /> : null}
      </div>
      {editing ? (
        <>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 lg:items-start">
          <div className="flex min-w-0 flex-col gap-3">
          <RoutinesSection date={date} routines={routines} logs={logs} closed={closed} notes={notes} />
          <NumbersSection date={date} log={log} yesterday={yesterday} />
          <MealsSection date={date} meals={meals} foods={foods} />
          <IntakeSection log={log} meals={meals} targets={profile.settings.targets} />
          </div>
          <div className="flex min-w-0 flex-col gap-3">
          <ExtrasSection date={date} log={log} meals={meals} />
          <Section>
            <LessonField date={date} log={log} books={books} />
            <div className="flex flex-col gap-1.5 border-t border-line pt-3">
              <label htmlFor="felt-line" className="text-[14px] text-ash">
                How did today feel
              </label>
              <LineInput id="felt-line" value={log?.feltLine ?? ''} placeholder="One line" onSave={(v) => dayLogRepo.update(date, { feltLine: v || undefined })} />
            </div>
          </Section>
          <Questions date={date} night={night} log={log} />
          <RantSection date={date} log={log} />
          <LifeFeed date={date} />
          </div>
          </div>
          <section className="tile flex flex-col gap-3 px-[18px] py-4 lg:max-w-[760px] lg:p-5" aria-label="Send to Claude">
          <span className="font-display text-[17px] leading-[1.25] font-semibold">Send to Claude</span>
          {promptMd !== undefined ? (
            <PromptHandoff
              promptMd={promptMd}
              model={ctx.model}
              copyLabel={past ? "Send yesterday's log" : "Send tonight's log"}
              onCopied={async () => {
                setSendError(undefined);
                try {
                  await sendNight(date, ctx);
                } catch (e) {
                  setSendError(e instanceof Error ? e.message : 'unknown error');
                }
              }}
              onReply={(md) => acceptReply(date, md, { ...ctx, knownNouns: nouns ?? [] })}
              initialReply={log?.rawDraft ?? ''}
              pastePlaceholder="Paste Claude's reply here."
            >
              {sendError ? <span className="text-bad">The night could not be closed ({sendError}). Copy it again to retry.</span> : null}
            </PromptHandoff>
          ) : null}
          </section>
        </>
      ) : null}
      <div className="flex flex-col gap-3 lg:max-w-[760px]">
        {!past ? <ReviewLinks date={date} onReview={onReview} /> : null}
        <EditLinks />
      </div>
    </Page>
  );
}

function LetterIn({ past, editing, summary, rantReply, onEdit }: { past: boolean; editing: boolean; summary?: string; rantReply?: string; onEdit: () => void }) {
  return (
    <div className="tile flex flex-col gap-1.5 px-[18px] py-4 lg:p-5" data-testid="letter-in">
      <span className="font-display text-[17px] font-semibold">{past ? "Yesterday's letter is in." : "Tonight's letter is in."}</span>
      {rantReply ? (
        <p className="m-0 text-ash">
          <span className="text-chalk">On your rant: </span>
          {rantReply}
        </p>
      ) : null}
      {summary ? (
        <p className="m-0 text-ash" data-testid="night-summary">
          {summary}
        </p>
      ) : null}
      <span className="flex gap-6 pt-1">
        <TextLink to={isHosted() ? '/morning' : '/'}>Read it</TextLink>
        {!editing ? <TextButton onClick={onEdit}>Edit the log</TextButton> : null}
      </span>
    </div>
  );
}

function LessonField({ date, log, books }: { date: string; log: DayLog | null; books: Book[] }) {
  const chosen = books.find((b) => b.id === log?.lessonBookId) ?? books[0];
  return (
    <div className="flex flex-col gap-1.5">
      <div className="text-[14px] text-ash">
        <label htmlFor="lesson-line">One lesson you used today</label>
        {books.length === 1 ? `, from ${books[0]!.title}` : null}
        {books.length > 1 ? (
          <>
            {', from '}
            <select
              aria-label="Book"
              className="cursor-pointer rounded-chip border-0 bg-slate-2 px-2 py-0.5 text-chalk"
              value={chosen?.id}
              onChange={(e) => void dayLogRepo.update(date, { lessonBookId: e.target.value })}
            >
              {books.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
            </select>
          </>
        ) : null}
      </div>
      <span className="self-start text-[14px]">
        <TextLink to="/edit/books">{books.length ? 'Change books' : 'Add the book you are reading'}</TextLink>
      </span>
      <LineInput
        id="lesson-line"
        value={log?.lessonApplied ?? ''}
        placeholder="Write a line"
        onSave={(v) => dayLogRepo.update(date, { lessonApplied: v || undefined, lessonBookId: v ? chosen?.id : log?.lessonBookId })}
      />
    </div>
  );
}

function Questions({ date, night, log }: { date: string; night: number; log: DayLog | null }) {
  const questions = questionsFor(night);
  return (
    <>
      <SectionHeader title="Three questions" note="answer any" />
      <Section>
        {questions.map((q) => (
          <div key={q.id} className="flex flex-col gap-1.5">
            <label htmlFor={`q-${q.id}`} className="text-[14px] text-ash">
              {q.text}
            </label>
            <LineInput
              id={`q-${q.id}`}
              value={log?.answers?.[q.id] ?? ''}
              placeholder="A line is enough"
              onSave={async (v) => {
                const current = (await dayLogRepo.get(date))?.answers ?? {};
                const answers = { ...current };
                if (v) answers[q.id] = v;
                else delete answers[q.id];
                await dayLogRepo.update(date, { answers });
              }}
            />
          </div>
        ))}
      </Section>
    </>
  );
}

/** Where to change what the night is measured against. */
function EditLinks() {
  return (
    <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 px-1 pt-1" data-testid="edit-links">
      <span className="text-ash">Change</span>
      <TextLink to="/edit/goals">Goals</TextLink>
      <TextLink to="/edit/books">Books</TextLink>
      <TextLink to="/vault/settings">Targets</TextLink>
    </div>
  );
}

function ReviewLinks({ date, onReview }: { date: string; onReview: (kind: 'weekly' | 'monthly') => void }) {
  const isSunday = weekdayOf(date) === 0;
  const monthDue = Number(date.slice(8, 10)) <= 3;
  return (
    <div className="tile flex flex-col divide-y divide-line px-4 py-1.5 lg:px-5" data-testid="review-links">
      <div className="flex min-h-12 items-center justify-between gap-3">
        <TextButton onClick={() => onReview('weekly')}>Weekly review</TextButton>
        <span className="text-[13px] text-ash">{isSunday ? 'tonight' : 'Sundays'}</span>
      </div>
      <div className="flex min-h-12 items-center justify-between gap-3">
        <TextButton onClick={() => onReview('monthly')}>Monthly digest</TextButton>
        <span className="text-[13px] text-ash">{monthDue ? 'due now' : '1st to 3rd'}</span>
      </div>
    </div>
  );
}
