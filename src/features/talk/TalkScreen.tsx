import { Navigate } from 'react-router';

/** /talk was the first voice screen. The console at the home route does all of it now. */
export function TalkScreen() {
  return <Navigate to="/" replace />;
}
