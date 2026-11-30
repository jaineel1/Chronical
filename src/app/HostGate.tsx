import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Navigate } from 'react-router';
import { useProfile } from '@/data/hooks';
import { retryHostSave, skipHostBoot, useHostSaveState } from '@/data/hostSaveState';
import { profileRepo } from '@/data/repo';
import type { Profile } from '@/data/types';
import { isHosted } from '@/lib/claude/host';
import { Button } from '@/ui/primitives';

/*
 * The claude.ai build keeps the game in the player's Claude account, and a browser that has never held
 * it (his phone, or a laptop whose storage was cleared) gets it from there on the first save round. Until
 * that round has said whether a game waits in the store, the onboarding is held back: a new game made
 * meanwhile would meet the real one as "two different games". A real game already in this browser is
 * shown at once; a demo or a half-done onboarding waits, because the store's real game replaces it.
 */

/** A game the player started for real in this browser: past onboarding, and not the demo. */
function isRealGame(profile: Profile | null | undefined): boolean {
  return !!profile?.onboardedAt && profile.settings?.demo !== true;
}

/** What the page shows while the first read of the store is under way, or after it failed. */
export function HostBootScreen() {
  const { boot, bootError } = useHostSaveState();
  if (boot !== 'failed') {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-coal px-6" aria-busy="true" data-testid="host-loading">
        <p className="m-0 text-ash" role="status">
          Loading your game from your Claude account
        </p>
      </div>
    );
  }
  return (
    <div className="flex min-h-dvh items-center justify-center bg-coal px-6" data-testid="host-failed">
      <div className="flex max-w-[420px] flex-col gap-4">
        <p className="m-0" role="alert">
          Your game could not be loaded from your Claude account.
        </p>
        <p className="m-0 text-ash">{bootError ? `${bootError} ` : ''}Nothing was changed, here or in your account.</p>
        <Button className="self-start" onClick={retryHostSave} data-testid="host-retry">
          Try again
        </Button>
        <div className="flex flex-col gap-1">
          <Button variant="text" className="self-start px-0!" onClick={skipHostBoot} data-testid="host-skip">
            Go on without it
          </Button>
          <span className="text-ash">
            Only when your Claude account holds no game yet. A game started here now cannot be joined with one that is there, and a backup brought
            in here replaces it at the next save.
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * Reads the profile straight from the database before anything is decided on its absence: right after
 * the first round brought a game in, the live query can still hold the empty browser for a moment.
 */
function useFreshProfile(enabled: boolean): Profile | null | undefined {
  const [fresh, setFresh] = useState<Profile | null | undefined>(undefined);
  useEffect(() => {
    if (!enabled) {
      setFresh(undefined);
      return;
    }
    let live = true;
    void profileRepo.get().then((p) => {
      if (live) setFresh(p ?? null);
    });
    return () => {
      live = false;
    };
  }, [enabled]);
  return fresh;
}

const quiet = <div className="min-h-dvh bg-coal" aria-busy="true" />;

/**
 * For RequireOnboarded in the claude.ai build: what to render instead of the game, or null when the
 * gate has nothing to say (the profile is onboarded, or the onboarding may open).
 */
export function useHostGate(profile: Profile | null | undefined): 'wait' | 'onboard' | null {
  const { boot } = useHostSaveState();
  const hosted = isHosted();
  const needsCheck = hosted && profile !== undefined && !profile?.onboardedAt && boot === 'ready';
  const fresh = useFreshProfile(needsCheck);
  if (!hosted || profile === undefined) return null;
  if (!isRealGame(profile) && boot !== 'ready') return 'wait';
  if (profile?.onboardedAt) return null;
  // Not onboarded in the live query: send to the onboarding only once the database agrees.
  if (fresh === undefined || fresh?.onboardedAt) return 'wait';
  return 'onboard';
}

/** Around the onboarding route in the claude.ai build: held back until the store has answered. */
export function HostOnboardingGate({ children }: { children: ReactNode }) {
  const profile = useProfile();
  const { boot } = useHostSaveState();
  const hosted = isHosted();
  const passed = useRef(!hosted);
  const fresh = useFreshProfile(hosted && !passed.current && boot === 'ready' && profile !== undefined);
  if (passed.current) return <>{children}</>;
  if (profile === undefined) return quiet;
  if (!isRealGame(profile) && boot !== 'ready') return <HostBootScreen />;
  if (!isRealGame(profile)) {
    if (fresh === undefined) return quiet;
    // The store's game just landed: home, without the welcome on the way.
    if (isRealGame(fresh)) return <Navigate to="/" replace />;
  }
  passed.current = true;
  return <>{children}</>;
}
