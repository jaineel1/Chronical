import { Navigate, Outlet } from 'react-router';
import { useProfile } from '@/data/hooks';
import { HostBootScreen, useHostGate } from './HostGate';

/**
 * Sends a fresh install to the Origin Sheet until it has been completed once. In the claude.ai build it
 * first waits for the store to say whether a game is waiting there (see HostGate).
 */
export function RequireOnboarded() {
  const profile = useProfile();
  const gate = useHostGate(profile);
  if (profile === undefined) {
    return <div className="min-h-dvh bg-coal" aria-busy="true" />;
  }
  if (gate === 'wait') return <HostBootScreen />;
  if (!profile?.onboardedAt) {
    return <Navigate to="/onboarding" replace />;
  }
  return <Outlet />;
}
