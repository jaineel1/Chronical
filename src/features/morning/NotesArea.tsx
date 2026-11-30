import { Fragment, useMemo } from 'react';
import { Link } from 'react-router';
import { dayLogRepo } from '@/data/repo';
import type { DayLog, Routine, RoutineLog } from '@/data/types';
import { weekdayOf } from '@/lib/dates';
import { isShieldNote } from '@/lib/game/streaks';
import { sumNutrition } from '@/lib/nutrition';
import { useMeals } from '@/features/campfire/queries';
import { NumberTile, SectionHeader, Section } from '@/ui/primitives';
import { dayTiles } from './dayTiles';
import { EditableSection } from './edit/EditableSection';
import { LineListEditor } from './edit/LineListEditor';
import { ProseEditor } from './edit/ProseEditor';
import { shieldNames, splitByNames, type NameTarget } from './linkNames';

/** Row markers: a small dot, red for a warning (the section title says what it is), ash otherwise. */
const WARN_DOT = <span className="block h-2 w-2 rounded-full bg-bad" />;
const QUIET_DOT = <span className="block h-1.5 w-1.5 rounded-full bg-ash" />;

/** A line of text where the player's own routines, goals, skills, people and books link to their editors. */
function LinkedText({ text, targets }: { text: string; targets: readonly NameTarget[] }) {
  const parts = useMemo(() => splitByNames(text, targets), [text, targets]);
  return (
    <>
      {parts.map((p, i) =>
        p.to ? (
          <Link key={i} to={p.to} className="link">
            {p.text}
          </Link>
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
        ),
      )}
    </>
  );
}

/** Rows with a small dot on the left and hairlines between them. */
function MarkedRows({ rows, marker }: { rows: { key: string; body: React.ReactNode; aside?: React.ReactNode }[]; marker: React.ReactNode }) {
  return (
    <ul className="m-0 flex list-none flex-col p-0">
      {rows.map((r, i) => (
        <li key={r.key} className={`flex items-start gap-3 ${i > 0 ? 'border-t border-line pt-2.5' : ''} ${i < rows.length - 1 ? 'pb-2.5' : ''}`}>
          <span className="flex h-[22px] w-2 shrink-0 items-center justify-center">{marker}</span>
          <span className="min-w-0 flex-1 break-words">{r.body}</span>
          {r.aside ? <span className="shrink-0 text-[13px] text-ash">{r.aside}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function DayNumbers({ source, routines, logs, desktop }: { source: DayLog; routines: Routine[]; logs: RoutineLog[]; desktop: boolean }) {
  const meals = useMeals(source.date);
  if (!meals) return null;
  const weekday = weekdayOf(source.date);
  const scheduled = routines.filter((r) => r.days.length === 0 || r.days.includes(weekday)).length;
  const done = logs.filter((l) => l.date === source.date && l.done).length;
  const { total } = sumNutrition(meals.map((m) => m.meal.nutrition));
  const tiles = dayTiles(source, { done, scheduled, closed: !!source.closedAt }, total);
  if (!tiles.length && !source.summaryMd) return null;
  return (
    <EditableSection
      title="The day in numbers"
      label="the day in numbers"
      testId="day-numbers"
      edit={(close) => (
        <ProseEditor
          label="The day in numbers"
          initial={source.summaryMd ?? ''}
          rows={4}
          onSave={async (summaryMd) => {
            await dayLogRepo.update(source.date, { summaryMd: summaryMd || undefined });
            close();
          }}
          onCancel={close}
        />
      )}
    >
      {tiles.length ? (
        <div className={`grid gap-x-4 gap-y-4 ${desktop ? 'grid-cols-3' : 'grid-cols-2'}`}>
          {tiles.map((t) => (
            <NumberTile key={t.label} label={t.label} value={t.value} unit={t.unit} />
          ))}
        </div>
      ) : null}
      {source.summaryMd ? (
        <p className={`m-0 text-ash ${tiles.length ? 'mt-1 border-t border-line pt-3' : ''}`} data-testid="morning-summary">
          {source.summaryMd}
        </p>
      ) : null}
    </EditableSection>
  );
}

function WatchOut({ source, warnings, targets }: { source: DayLog; warnings: string[]; targets: readonly NameTarget[] }) {
  const alerts = warnings.filter((w) => !isShieldNote(w));
  const shieldNotes = warnings.filter(isShieldNote);
  const names = shieldNames(shieldNotes);
  const shieldRows = names.length ? names : shieldNotes;
  return (
    <>
      {alerts.length || source.warnings.length ? (
        <EditableSection
          title="Watch out"
          note={`${alerts.length} ${alerts.length === 1 ? 'warning' : 'warnings'}`}
          label="the warnings"
          testId="warnings"
          edit={(close) => (
            <LineListEditor
              label="Warning"
              initial={source.warnings}
              onSave={async (lines) => {
                await dayLogRepo.update(source.date, { warnings: lines });
                close();
              }}
              onCancel={close}
            />
          )}
        >
          <MarkedRows
            marker={WARN_DOT}
            rows={alerts.map((w) => ({ key: w, body: <LinkedText text={w} targets={targets} /> }))}
          />
        </EditableSection>
      ) : null}
      {shieldRows.length ? (
        <div className="flex flex-col" data-testid="shields">
          <SectionHeader title="Shields" note="none left this week" />
          <Section>
            <MarkedRows
              marker={QUIET_DOT}
              rows={shieldRows.map((n) => ({ key: n, body: names.length ? <LinkedText text={n} targets={targets} /> : n, aside: names.length ? 'used this week' : undefined }))}
            />
          </Section>
        </div>
      ) : null}
    </>
  );
}

function Patterns({ source, targets }: { source: DayLog; targets: readonly NameTarget[] }) {
  if (!source.insights.length) return null;
  return (
    <EditableSection
      title="Patterns"
      label="the patterns"
      testId="patterns"
      edit={(close) => (
        <LineListEditor
          label="Pattern"
          initial={source.insights}
          onSave={async (lines) => {
            await dayLogRepo.update(source.date, { insights: lines });
            close();
          }}
          onCancel={close}
        />
      )}
    >
      <MarkedRows
        marker={QUIET_DOT}
        rows={source.insights.map((t, i) => ({ key: `${i}-${t}`, body: <LinkedText text={t} targets={targets} /> }))}
      />
    </EditableSection>
  );
}

function Lesson({ source }: { source: DayLog }) {
  const lesson = source.lessonMd?.trim();
  if (!lesson) return null;
  return (
    <EditableSection
      title="Lesson"
      label="the lesson"
      testId="lesson"
      edit={(close) => (
        <ProseEditor
          label="Lesson"
          initial={lesson}
          rows={3}
          onSave={async (lessonMd) => {
            await dayLogRepo.update(source.date, { lessonMd: lessonMd || undefined });
            close();
          }}
          onCancel={close}
        />
      )}
    >
      <p className="m-0 font-display text-[19px] leading-[1.35] font-medium">{lesson}</p>
    </EditableSection>
  );
}

/** The notes under the letter: the day in numbers, warnings, shields, patterns and the lesson. */
export function NotesArea({
  source,
  warnings,
  routines,
  logs,
  targets,
  desktop = false,
}: {
  source: DayLog | null;
  warnings: string[];
  routines: Routine[];
  logs: RoutineLog[];
  targets: readonly NameTarget[];
  desktop?: boolean;
}) {
  if (!source) return null;
  return (
    <div className="flex flex-col gap-3" data-testid="notes">
      <DayNumbers source={source} routines={routines} logs={logs} desktop={desktop} />
      <WatchOut source={source} warnings={warnings} targets={targets} />
      <Patterns source={source} targets={targets} />
      <Lesson source={source} />
    </div>
  );
}

const EDIT_LINKS = [
  ['Routines', '/edit/routines'],
  ['Goals', '/edit/goals'],
  ['Skills', '/edit/skills'],
  ['People', '/edit/people'],
  ['Books', '/edit/books'],
  ['Past days', '/edit/days'],
] as const;

/** The quiet last row of Morning: every editor for the player's own things, as pills. */
export function EditLinksRow() {
  return (
    <nav aria-label="Editors" className="flex flex-wrap items-center gap-2 pt-1 text-[14px]" data-testid="edit-links">
      <span className="mr-1 text-ash">Edit</span>
      {EDIT_LINKS.map(([label, to]) => (
        <Link key={to} to={to} className="inline-flex h-9 items-center rounded-full bg-slate px-3.5 text-chalk no-underline hover:bg-slate-2">
          {label}
        </Link>
      ))}
    </nav>
  );
}
