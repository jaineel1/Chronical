import { Link } from 'react-router';
import { PILLAR_LABEL } from '@/data/types';
import { TileTitle } from '@/features/console/bits';
import { currentStage, endText } from '@/features/programs/stages';
import { clip, newestAdvice, untilText } from './lib';
import { useGoalRows, type GoalRow } from './queries';

/** Up to three active goals, shown. */
export const TILE_GOALS = 3;

/** The line under a goal: its next open recommendation, else where its stage ends, else its date. */
export function nextLine(row: GoalRow, today: string): string {
  const advice = newestAdvice(row.notes);
  if (advice) return clip(advice.text, 90);
  const cur = currentStage(row.milestones, today);
  if (cur && cur.stage.dueDate) return `${cur.stage.title}, ${endText(cur.stage.dueDate, today)}`;
  if (row.goal.targetDate) return `Target ${untilText(row.goal.targetDate, today)}`;
  return PILLAR_LABEL[row.goal.pillar];
}

/**
 * Home: up to three active goals, each with its next open recommendation or the end of its stage.
 * Opens /goals. Nothing with no active goal. No model call.
 */
export function GoalsTile({ date, className = '' }: { date: string; className?: string; onTalk?: (line: string) => void }) {
  const rows = useGoalRows();
  const active = (rows ?? []).filter((r) => r.goal.status === 'active');
  if (!active.length) return null;
  const shown = active.slice(0, TILE_GOALS);
  return (
    <section aria-label="Goals" className={`tile flex min-w-0 flex-col gap-1 p-4 lg:p-5 ${className}`} data-testid="tile-goals">
      <Link to="/goals" className="-my-1 flex min-h-11 items-center rounded-inner text-chalk no-underline" data-testid="tile-goals-open">
        <span className="flex-1">
          <TileTitle note={active.length > shown.length ? `${active.length} active` : undefined}>Goals</TileTitle>
        </span>
      </Link>
      <ul className="m-0 flex list-none flex-col p-0">
        {shown.map((r) => (
          <li key={r.goal.id} className="border-t border-line first:border-t-0">
            <Link to={`/goals/${r.goal.id}`} className="flex min-h-11 flex-col justify-center py-2 text-chalk no-underline" data-testid="tile-goal">
              <span className="leading-snug">{r.goal.title}</span>
              <span className="text-[13px] text-ash">{nextLine(r, date)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
