import { Route, Routes } from 'react-router';
import { StudyList } from './StudyList';
import { SubjectDetail } from './SubjectDetail';

/** `/study`: every subject, the nearest exam first. `/study/:id`: one subject and its topics. */
export function StudyScreen() {
  return (
    <Routes>
      <Route index element={<StudyList />} />
      <Route path=":id" element={<SubjectDetail />} />
      <Route path="*" element={<StudyList />} />
    </Routes>
  );
}
