import { Link } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { openOf, progressOf, untilText } from './lib';
import { useDay, useGoalRows, type GoalRow } from './queries';
import { useVoiceSession } from '@/features/console/sessionContext';
import { PILLAR_LABEL } from '@/data/types';
import { Bar, Button, Empty, PillarDot } from '@/ui/primitives';

export const TALK_GOALS = 'Let\'s talk about my goals. What matters most right now, what should I do and what should I stop?';

function GoalCard({ row, today }: { row: GoalRow; today: string }) {
  const { goal, milestones, notes } = row;
  const progress = progressOf(milestones, today);
  const advice = openOf(notes, 'advice').length;
  const until = untilText(goal.targetDate, today);
  const late = !!goal.targetDate && goal.status === 'active' && until.endsWith('late');
  return (
    <li>
      <Link to={`/goals/${goal.id}`} className="tile hs-press flex min-h-11 flex-col gap-2 p-4 text-chalk no-underline lg:p-5" data-testid="goal-card">
        <span className="flex items-baseline justify-between gap-3">
          <span className="font-display text-[17px] font-semibold leading-tight">{goal.title}</span>
          <span className={`shrink-0 text-[13px] ${late ? 'text-bad' : 'text-ash'}`}>{until}</span>
        </span>
        <span className="flex items-center gap-2 text-[13px] text-ash">
          <PillarDot pillar={goal.pillar} />
          {PILLAR_LABEL[goal.pillar]}
        </span>
        {progress ? (
          <span className="flex items-center gap-3 text-[13px] text-ash">
            {progress.fraction !== undefined ? <Bar value={progress.fraction} max={1} pillar={goal.pillar} label={`${goal.title}: ${progress.label}`} /> : null}
            <span className="shrink-0">{progress.label}</span>
          </span>
        ) : null}
        <span className="text-[13px] text-ash">{advice ? `${advice} recommendation${advice === 1 ? '' : 's'} open` : 'No recommendations open'}</span>
      </Link>
    </li>
  );
}

/** /goals: active goals first, then parked and done folded. No model call. */
export function GoalList() {
  const rows = useGoalRows();
  const today = useDay();
  const session = useVoiceSession();
  const active = (rows ?? []).filter((r) => r.goal.status === 'active');
  const rest = (rows ?? []).filter((r) => r.goal.status !== 'active');
  useShellBar('Goals', rows && active.length ? `${active.length} active` : undefined);
  if (rows === undefined) return <Page>{null}</Page>;
  return (
    <Page>
      {active.length ? (
        <ul className="m-0 flex list-none flex-col gap-3 p-0" data-testid="goal-list">
          {active.map((r) => (
            <GoalCard key={r.goal.id} row={r} today={today} />
          ))}
        </ul>
      ) : (
        <Empty
          action={
            session?.online ? (
              <Button type="button" onClick={() => session.ask("I want to set a goal. Ask me what matters most right now.")} data-testid="goals-talk">
                Talk about my goals
              </Button>
            ) : undefined
          }
        >
          <span data-testid="goals-empty">Tell Claude what you want, and your goals show here.</span>
        </Empty>
      )}
      {rest.length ? (
        <details className="tile p-4 lg:p-5" data-testid="goals-folded">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
            <span className="font-display text-[17px] font-semibold">Parked and done</span>
            <span className="text-[13px] text-ash">{rest.length}</span>
          </summary>
          <ul className="m-0 mt-2 flex list-none flex-col p-0">
            {rest.map((r) => (
              <li key={r.goal.id} className="border-t border-line first:border-t-0">
                <Link to={`/goals/${r.goal.id}`} className="flex min-h-11 items-center justify-between gap-3 py-2 text-chalk no-underline">
                  <span>{r.goal.title}</span>
                  <span className="text-[13px] text-ash">{r.goal.status === 'done' ? 'Done' : 'Parked'}</span>
                </Link>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </Page>
  );
}
