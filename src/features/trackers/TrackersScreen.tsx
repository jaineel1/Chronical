import { Route, Routes } from 'react-router';
import { TrackerDetail } from './ui/TrackerDetail';
import { TrackerList } from './ui/TrackerList';

/** `/trackers` (every tracker) and `/trackers/:id` (one tracker). */
export function TrackersScreen() {
  return (
    <Routes>
      <Route index element={<TrackerList />} />
      <Route path=":id" element={<TrackerDetail />} />
    </Routes>
  );
}
