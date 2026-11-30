import { Route, Routes } from 'react-router';
import { PageList } from './ui/PageList';
import { PageView } from './ui/PageView';

/** `/notebook` (every page) and `/notebook/:id` (one page). */
export function NotebookScreen() {
  return (
    <Routes>
      <Route index element={<PageList />} />
      <Route path=":id" element={<PageView />} />
    </Routes>
  );
}
