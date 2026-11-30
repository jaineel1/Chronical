import { Navigate } from 'react-router';
import { Page } from '@/app/Shell';
import { GoalsTile } from '@/features/goals/GoalsTile';
import { DayClock } from '@/features/now/DayClock';
import { ComingUp } from './ComingUp';
import { NOW_DAYS_AHEAD } from './dayRoute';
import { NextUp } from './NextUp';
import { useDayToday } from './queries';
import { TodayCard } from './TodayCard';
import { addDays } from '@/lib/dates';

/**
 * `/now` and `/now/:date`: Today with its routines, Next up, Coming up, Goals, then the day's clock.
 * A day behind shows its routines as they ended (with a way to edit it) and leaves out Next up and
 * Coming up; a day ahead shows the routines scheduled and the first thing on that day.
 */
export function DayPage({ date: routed }: { date?: string }) {
  const { today } = useDayToday();
  const date = routed ?? today;
  if (date > addDays(today, NOW_DAYS_AHEAD)) return <Navigate to="/now" replace />;
  const past = date < today;

  return (
    <Page wide>
      <div className={`grid grid-cols-1 gap-3 ${past ? '' : 'lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]'}`}>
        <TodayCard date={date} />
        {past ? null : <NextUp date={date} />}
      </div>
      {past ? null : <ComingUp today={today} />}
      <GoalsTile date={today} />
      <h2 className="m-0 pt-4 pb-1 font-display text-[22px] leading-tight font-semibold" data-testid="clock-title">
        The day's clock
      </h2>
      <DayClock date={date} />
    </Page>
  );
}
