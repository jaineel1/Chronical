import { useSyncExternalStore } from 'react';

/**
 * Where this page's first read of the claude.ai store stands (the claude.ai build only):
 * - `loading`: the first round has not finished, so whether a game waits in the store is not known yet;
 * - `ready`: it finished (the store's game, if any, is here now), or the page has no store at all;
 * - `failed`: it failed, or the host did not answer within BOOT_TIMEOUT_MS. A late answer still wins.
 */
export type HostBoot = 'loading' | 'ready' | 'failed';

/** How long the first round may take before the page says the store is not answering. */
export const BOOT_TIMEOUT_MS = 10_000;

/** Where the save to the claude.ai artifact store stands, for the shell. */
export interface HostSaveState {
  /** True once this page has reached the store and the game is being kept there. */
  active: boolean;
  savedAt?: string;
  error?: string;
  /** True when the last round refused to touch either side (two different games, another player's game). */
  blocked?: boolean;
  boot: HostBoot;
  /** Why the first read failed, in words for the player. */
  bootError?: string;
}

let state: HostSaveState = { active: false, boot: 'loading' };
const listeners = new Set<() => void>();
let retry: (() => void) | null = null;

export function getHostSaveState(): HostSaveState {
  return state;
}

export function setHostSaveState(next: Partial<HostSaveState>): void {
  state = { ...state, ...next };
  for (const l of listeners) l();
}

export function useHostSaveState(): HostSaveState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getHostSaveState,
  );
}

/** HostSave registers how to run a round at once (null when it unmounts). */
export function setHostRetry(fn: (() => void) | null): void {
  retry = fn;
}

/**
 * Read the store again now, as on opening the page: the first-read state goes back to `loading` until
 * the round finishes. Does nothing where no save runs (every build but the claude.ai one).
 */
export function retryHostSave(): void {
  if (!retry) return;
  setHostSaveState({ boot: 'loading', bootError: undefined });
  retry();
}

/** The player chose to go on without the store for this page load (it stays unread until the next round). */
export function skipHostBoot(): void {
  setHostSaveState({ boot: 'ready', bootError: undefined });
}
