import { Navigate, useParams } from 'react-router';
import { DayPage } from '@/features/day/DayPage';
import { isDayKey } from '@/features/day/dayRoute';

/** `/now` (today) and `/now/:date`: the Day screen. A path that is not a date goes to today. */
export function NowScreen() {
  const date = useParams()['*'] || undefined;
  if (date !== undefined && !isDayKey(date)) return <Navigate to="/now" replace />;
  return <DayPage date={date} />;
}
