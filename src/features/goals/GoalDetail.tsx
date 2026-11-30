import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { GOAL_NOTE_CHARS, goalNoteRepo } from '@/data/goalNoteRepo';
import { PILLAR_LABEL, type GoalNote, type GoalNoteKind } from '@/data/types';
import { useVoiceSession } from '@/features/console/sessionContext';
import { isStage, stageState, stagesOf, spanText, stateText } from '@/features/programs/stages';
import { dayLabel, dayName, withUnit } from '@/features/trackers/lib/format';
import { Bar, BackLink, Button, PillarDot, TextInput } from '@/ui/primitives';
import { closedAdvice, metricFraction, openOf, untilText, whoText } from './lib';
import { useDay, useGoalPage, useGoalRow, useGoalTracker, type GoalRow } from './queries';

/** What "Talk about this goal" says. */
export function talkLine(title: string): string {
  return `Let's talk about my goal "${title}". What should I do, what should I stop, and what do you recommend next?`;
}

interface Undo {
  id: string;
  text: string;
  verb: string;
}

const H2 = 'm-0 font-display text-[17px] font-semibold leading-tight';

function UndoLine({ undo, onUndo }: { undo: Undo | null; onUndo(): void }) {
  if (!undo) return null;
  return (
    <p className="m-0 flex flex-wrap items-center gap-x-3 text-[13px] text-ash" role="status" data-testid="goal-undo">
      <span>
        {undo.verb}: {undo.text}
      </span>
      <Button variant="text" type="button" className="min-h-11" onClick={onUndo} data-testid="goal-undo-button">
        Undo
      </Button>
    </p>
  );
}

function AddLine({ goalId, kind, today, label }: { goalId: string; kind: GoalNoteKind; today: string; label: string }) {
  const [text, setText] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    await goalNoteRepo.add({ goalId, kind, text, from: 'you', date: today });
    setText('');
  };
  return (
    <form onSubmit={(e) => void submit(e)} className="flex items-center gap-2" aria-label={label}>
      <TextInput value={text} maxLength={GOAL_NOTE_CHARS} placeholder={kind === 'do' ? 'Add something to do' : 'Add something to keep away from'} aria-label={label} onChange={(e) => setText(e.target.value)} data-testid={`add-${kind}`} />
      <Button variant="outline" type="submit" data-testid={`add-${kind}-submit`}>
        Add
      </Button>
    </form>
  );
}

/** "Do" and "Do not": the open lines, who said each, retire with one tap (and undo), and a field to type one. */
function LinesTile({ kind, title, row, today }: { kind: 'do' | 'dont'; title: string; row: GoalRow; today: string }) {
  const [undo, setUndo] = useState<Undo | null>(null);
  const open = openOf(row.notes, kind);
  const retire = async (n: GoalNote) => {
    await goalNoteRepo.close(n.id, 'dropped');
    setUndo({ id: n.id, text: n.text, verb: 'Retired' });
  };
  return (
    <section aria-label={title} className="tile flex flex-col gap-1 p-4 lg:p-5" data-testid={`lines-${kind}`}>
      <h2 className={H2}>{title}</h2>
      {open.length ? (
        <ul className="m-0 flex list-none flex-col p-0">
          {open.map((n) => (
            <li key={n.id} className="flex items-center gap-3 border-t border-line first:border-t-0" data-testid="goal-line">
              <span className="flex min-w-0 flex-1 flex-col py-2">
                <span className="leading-snug">{n.text}</span>
                {whoText(n) ? <span className="text-[13px] text-ash">{whoText(n)}</span> : null}
              </span>
              <Button variant="text" type="button" className="min-h-11 shrink-0" onClick={() => void retire(n)} aria-label={`Retire: ${n.text}`}>
                Retire
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 text-[13px] text-ash">{kind === 'do' ? 'Nothing yet. Say what you will do for this goal, or type it below.' : 'Nothing yet. Say what to keep away from, or type it below.'}</p>
      )}
      <UndoLine
        undo={undo}
        onUndo={() => {
          if (undo) void goalNoteRepo.reopen(undo.id);
          setUndo(null);
        }}
      />
      <AddLine goalId={row.goal.id} kind={kind} today={today} label={`${title}: add a line`} />
    </section>
  );
}

/** "Claude recommends": open advice with Done and Not for me; earlier ones folded with their outcome. */
function AdviceTile({ row }: { row: GoalRow }) {
  const [undo, setUndo] = useState<Undo | null>(null);
  const open = openOf(row.notes, 'advice');
  const earlier = closedAdvice(row.notes);
  const close = async (n: GoalNote, outcome: 'done' | 'dropped') => {
    await goalNoteRepo.close(n.id, outcome);
    setUndo({ id: n.id, text: n.text, verb: outcome === 'done' ? 'Marked done' : 'Set aside' });
  };
  return (
    <section aria-label="Claude recommends" className="tile flex flex-col gap-1 p-4 lg:p-5" data-testid="lines-advice">
      <h2 className={H2}>Claude recommends</h2>
      {open.length ? (
        <ul className="m-0 flex list-none flex-col p-0">
          {open.map((n) => (
            <li key={n.id} className="flex flex-col border-t border-line pt-2 first:border-t-0 first:pt-0" data-testid="goal-advice">
              <span className="leading-snug">{n.text}</span>
              <span className="flex flex-wrap gap-x-5">
                <Button variant="text" type="button" className="min-h-11" onClick={() => void close(n, 'done')} aria-label={`Done: ${n.text}`}>
                  Done
                </Button>
                <Button variant="text" type="button" className="min-h-11" onClick={() => void close(n, 'dropped')} aria-label={`Not for me: ${n.text}`}>
                  Not for me
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 text-[13px] text-ash">Nothing open. Talk about this goal and Claude will say what it recommends next.</p>
      )}
      <UndoLine
        undo={undo}
        onUndo={() => {
          if (undo) void goalNoteRepo.reopen(undo.id);
          setUndo(null);
        }}
      />
      {earlier.length ? (
        <details data-testid="advice-earlier">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
            <span>Earlier</span>
            <span className="text-[13px] text-ash">{earlier.length}</span>
          </summary>
          <ul className="m-0 flex list-none flex-col p-0">
            {earlier.map((n) => (
              <li key={n.id} className="flex items-center gap-3 border-t border-line first:border-t-0" data-testid="goal-advice-earlier">
                <span className="flex min-w-0 flex-1 flex-col py-2">
                  <span className="leading-snug text-ash">{n.text}</span>
                  <span className="text-[13px] text-ash">{n.outcome === 'done' ? 'Done' : 'Not for me'}</span>
                </span>
                <Button variant="text" type="button" className="min-h-11 shrink-0" onClick={() => void goalNoteRepo.reopen(n.id)} aria-label={`Bring back: ${n.text}`}>
                  Bring back
                </Button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

/** Where it stands: stages as a path, milestones with bars, the tracker's latest reading, the page. */
function Standing({ row, today }: { row: GoalRow; today: string }) {
  const { goal, milestones } = row;
  const tracker = useGoalTracker(goal, today);
  const page = useGoalPage(goal);
  const stages = stagesOf(milestones);
  const plain = milestones.filter((m) => !isStage(m));
  const hasTracker = !!tracker;
  const hasPage = !!goal.page && !!page;
  if (!stages.length && !plain.length && !hasTracker && !hasPage) {
    return (
      <section aria-label="Where it stands" className="tile flex flex-col gap-1 p-4 lg:p-5" data-testid="goal-standing">
        <h2 className={H2}>Where it stands</h2>
        <p className="m-0 text-[13px] text-ash">No steps yet. Ask Claude to break this goal into stages or milestones.</p>
      </section>
    );
  }
  return (
    <section aria-label="Where it stands" className="tile flex flex-col gap-3 p-4 lg:p-5" data-testid="goal-standing">
      <h2 className={H2}>Where it stands</h2>
      {stages.length ? (
        <ol className="m-0 flex list-none flex-col p-0" aria-label="Stages">
          {stages.map((s, i) => {
            const state = stageState(s, today);
            return (
              <li key={s.id} className="flex gap-3 border-t border-line py-2 first:border-t-0" data-testid="goal-stage" data-state={state}>
                <span className={`mt-0.5 w-5 shrink-0 text-[13px] ${state === 'running' ? 'text-chalk' : 'text-ash'}`}>{i + 1}</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={`leading-snug ${state === 'running' ? 'font-medium' : state === 'done' ? 'text-ash' : ''}`}>{s.title}</span>
                  <span className="text-[13px] text-ash">
                    {[spanText(s), stateText(s, today)].filter(Boolean).join(', ')}
                  </span>
                  {s.focus ? <span className="text-[13px] text-ash">{s.focus}</span> : null}
                </span>
              </li>
            );
          })}
        </ol>
      ) : null}
      {plain.length ? (
        <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Milestones">
          {plain.map((m) => {
            const f = m.doneAt ? 1 : metricFraction(m);
            const metric = typeof m.current === 'number' && typeof m.target === 'number' ? `${m.current} of ${m.target}${m.unit ? ` ${m.unit}` : ''}` : '';
            return (
              <li key={m.id} className="flex flex-col gap-1" data-testid="goal-milestone">
                <span className="flex items-baseline justify-between gap-3">
                  <span className={m.doneAt ? 'text-ash line-through decoration-1' : ''}>{m.title}</span>
                  <span className="shrink-0 text-[13px] text-ash">{m.doneAt ? 'Done' : metric || (m.dueDate ? untilText(m.dueDate, today) : '')}</span>
                </span>
                {f !== undefined ? <Bar value={f} max={1} thin pillar={goal.pillar} label={`${m.title}: ${m.doneAt ? 'done' : metric}`} /> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {hasTracker || hasPage ? (
        <ul className="m-0 flex list-none flex-col p-0 text-[15px]">
          {tracker ? (
            <li className="border-t border-line first:border-t-0">
              <Link to={tracker.real ? `/trackers/${tracker.tracker.id}` : '/trackers'} className="link flex min-h-11 items-center justify-between gap-3" data-testid="goal-tracker">
                <span>{tracker.tracker.name}</span>
                <span className="text-[13px] text-ash no-underline">{tracker.last ? `${withUnit(tracker.last.value, tracker.tracker.unit)}, ${dayLabel(tracker.last.date, today)}` : 'No readings yet'}</span>
              </Link>
            </li>
          ) : null}
          {hasPage && page ? (
            <li className="border-t border-line first:border-t-0">
              <Link to={`/notebook/${page.id}`} className="link flex min-h-11 items-center justify-between gap-3" data-testid="goal-page">
                <span>{page.title}</span>
                <span className="text-[13px] text-ash no-underline">Method page</span>
              </Link>
            </li>
          ) : null}
        </ul>
      ) : null}
    </section>
  );
}

/** /goals/:id: one goal: where it stands, what to do and not do, and what Claude recommends. No model call. */
export function GoalDetail() {
  const { id } = useParams();
  const row = useGoalRow(id);
  const today = useDay();
  const session = useVoiceSession();
  useShellBar(row?.goal.title ?? 'Goal', row ? untilText(row.goal.targetDate, today) : undefined);
  if (row === undefined) return <Page>{null}</Page>;
  if (row === null) {
    return (
      <Page>
        <BackLink to="/goals">All goals</BackLink>
        <p className="m-0 text-ash" data-testid="goal-missing">
          This goal is not here any more.
        </p>
      </Page>
    );
  }
  const { goal } = row;
  return (
    <Page>
      <BackLink to="/goals">All goals</BackLink>
      <section aria-label={goal.title} className="tile flex flex-col gap-2 p-4 lg:p-5" data-testid="goal-head">
        <h2 className="m-0 font-display text-[22px] font-semibold leading-tight">{goal.title}</h2>
        <p className="m-0 flex items-center gap-2 text-[13px] text-ash">
          <PillarDot pillar={goal.pillar} />
          {PILLAR_LABEL[goal.pillar]}
          {goal.status === 'active' ? '' : goal.status === 'done' ? ', done' : ', parked'}
        </p>
        {goal.why.trim() ? <p className="m-0 leading-snug">{goal.why}</p> : null}
        <p className="m-0 text-[13px] text-ash">{goal.targetDate ? `Target ${dayName(goal.targetDate)}, ${untilText(goal.targetDate, today)}` : 'No target date'}</p>
        <div className="flex flex-wrap items-center gap-x-5">
          {session?.online ? (
            <Button type="button" onClick={() => session.ask(talkLine(goal.title))} data-testid="goal-talk">
              Talk about this goal
            </Button>
          ) : null}
          <Link to={`/edit/goals/${goal.id}`} className="link inline-flex min-h-11 items-center" data-testid="goal-edit">
            Edit this goal
          </Link>
        </div>
      </section>
      <Standing row={row} today={today} />
      <LinesTile kind="do" title="Do" row={row} today={today} />
      <LinesTile kind="dont" title="Do not" row={row} today={today} />
      <AdviceTile row={row} />
    </Page>
  );
}
