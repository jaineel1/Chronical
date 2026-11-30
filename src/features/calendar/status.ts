/**
 * Where sending to his calendar stands on this device, for the screen and for Claude's context: the
 * last pass (kept in localStorage, so it survives a reload), whether one runs now, the last error code,
 * and whether this view may call the connector without his click.
 */
import { useSyncExternalStore } from 'react';

export interface PassCounts {
  created: number;
  updated: number;
  deleted: number;
  adopted: number;
}

export interface MirrorStatus {
  running: boolean;
  /** Epoch ms of the last pass that finished without an error. */
  lastAt?: number;
  last?: PassCounts;
  /** The code of the last failure, cleared by a clean pass. */
  error?: string;
  /** True when the connector has not been allowed in this view yet: a pass waits for his click. */
  waiting?: boolean;
}

const KEY = 'chronicle.calendar.last';
const listeners = new Set<() => void>();

function load(): MirrorStatus {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (!raw) return { running: false };
    const v = JSON.parse(raw) as { lastAt?: unknown; last?: unknown };
    const last = v.last as PassCounts | undefined;
    return {
      running: false,
      lastAt: typeof v.lastAt === 'number' ? v.lastAt : undefined,
      last: last && typeof last.created === 'number' ? last : undefined,
    };
  } catch {
    return { running: false };
  }
}

let state: MirrorStatus = load();

export function getMirrorStatus(): MirrorStatus {
  return state;
}

export function setMirrorStatus(next: Partial<MirrorStatus>): void {
  state = { ...state, ...next };
  if ('lastAt' in next || 'last' in next) {
    try {
      globalThis.localStorage?.setItem(KEY, JSON.stringify({ lastAt: state.lastAt, last: state.last }));
    } catch {
      /* private mode: the status lives for this page only */
    }
  }
  for (const l of listeners) l();
}

/** For tests: forget everything, stored copy included. */
export function resetMirrorStatus(): void {
  try {
    globalThis.localStorage?.removeItem(KEY);
  } catch {
    /* nothing stored */
  }
  state = { running: false };
  for (const l of listeners) l();
}

export function useMirrorStatus(): MirrorStatus {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getMirrorStatus,
  );
}
