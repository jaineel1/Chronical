/**
 * The last failed copy on this device (kept in localStorage, so it survives a reload): when, why, and the
 * file name it was making. A good copy clears it; the good copy itself lives in `settings.driveBackup`.
 */
import { useSyncExternalStore } from 'react';

export interface DriveFailure {
  at: number;
  code: string;
  name: string;
}

const KEY = 'chronicle.driveBackup.failure';
const listeners = new Set<() => void>();

function load(): DriveFailure | null {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<DriveFailure>;
    return typeof v.at === 'number' && typeof v.code === 'string' ? { at: v.at, code: v.code, name: typeof v.name === 'string' ? v.name : '' } : null;
  } catch {
    return null;
  }
}

let state: DriveFailure | null = load();

export function getDriveFailure(): DriveFailure | null {
  return state;
}

export function setDriveFailure(next: DriveFailure | null): void {
  state = next;
  try {
    if (next) globalThis.localStorage?.setItem(KEY, JSON.stringify(next));
    else globalThis.localStorage?.removeItem(KEY);
  } catch {
    /* private mode: kept for this page only */
  }
  for (const l of listeners) l();
}

export function useDriveFailure(): DriveFailure | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getDriveFailure,
  );
}
