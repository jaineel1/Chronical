import { Navigate, Route, Routes, useParams } from 'react-router';
import { addDays } from '@/lib/dates';
import { useToday } from './queries';
import { DayView } from './ui/DayView';

function OneDay() {
  const { date } = useParams();
  const today = useToday();
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || addDays(date, 0) !== date) return <Navigate to="/food" replace />;
  if (date >= today) return <Navigate to="/food" replace />;
  return <DayView date={date} />;
}

function Today() {
  return <DayView date={useToday()} />;
}

/** `/food` (today) and `/food/:date` (any earlier day): the day's foods with grams and macros against the targets. */
export function FoodScreen() {
  return (
    <Routes>
      <Route index element={<Today />} />
      <Route path=":date" element={<OneDay />} />
    </Routes>
  );
}
