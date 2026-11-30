/** A VoiceHost for tests: records what was kept and holds the pending list. */
import { vi } from 'vitest';
import type { Kept, PendingChange, VoiceHost } from './commands';

export const TEST_DATE = '2026-11-25';

export function makeHost(over: Partial<VoiceHost> = {}) {
  const kept: Kept[] = [];
  let pending: PendingChange[] = [];
  const host: VoiceHost = {
    date: TEST_DATE,
    turn: 1,
    now: new Date(2026, 10, 25, 13, 0),
    navigate: vi.fn(),
    focusPillar: vi.fn(),
    requestNight: vi.fn(),
    getPending: () => pending,
    setPending: (next) => {
      pending = next;
    },
    keep: (k) => kept.push(k),
    ...over,
  };
  return { host, kept, pending: () => pending };
}
