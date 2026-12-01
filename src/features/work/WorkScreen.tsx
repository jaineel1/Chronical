import { Route, Routes } from 'react-router';
import { ProjectDetail } from './ProjectDetail';
import { WorkList } from './WorkList';

/** `/work`: every project, the nearest due date first. `/work/:id`: one project and its sessions. */
export function WorkScreen() {
  return (
    <Routes>
      <Route index element={<WorkList />} />
      <Route path=":id" element={<ProjectDetail />} />
      <Route path="*" element={<WorkList />} />
    </Routes>
  );
}
