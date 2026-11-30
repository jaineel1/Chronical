import { Route, Routes } from 'react-router';
import { GoalDetail } from './GoalDetail';
import { GoalList } from './GoalList';

/** `/goals`: every goal. `/goals/:id`: one goal, with what to do, what not to do and Claude's recommendations. */
export function GoalsScreen() {
  return (
    <Routes>
      <Route index element={<GoalList />} />
      <Route path=":id" element={<GoalDetail />} />
      <Route path="*" element={<GoalList />} />
    </Routes>
  );
}
