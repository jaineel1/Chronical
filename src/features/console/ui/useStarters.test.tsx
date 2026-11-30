import { beforeEach, describe, expect, it } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { cardRepo } from '@/data/cardRepo';
import { datedRepo } from '@/data/datedRepo';
import { resetAll } from '@/data/repo';
import { seedDemo } from '@/data/seed';
import { addDays, todayKey } from '@/lib/dates';
import { useStarters } from './useStarters';

const afternoon = new Date(2026, 10, 26, 15, 0);

beforeEach(async () => {
  await resetAll();
});

describe('useStarters', () => {
  it('with nothing on: only "What do I do now"', async () => {
    const date = todayKey(4);
    const { result } = renderHook(() => useStarters({ date, now: afternoon, rollover: 4, jots: 0 }));
    await waitFor(() => expect(result.current).toEqual(['What do I do now']));
  });

  it('reads jots, late items, due cards and the demo program', async () => {
    await seedDemo();
    const date = todayKey(4);
    await datedRepo.add({ text: 'Pay the hosting bill', date: addDays(date, -2) });
    await cardRepo.addMany([{ deck: 'Networks', front: 'TCP handshake?', back: 'SYN, SYN-ACK, ACK' }], date);
    const { result } = renderHook(() => useStarters({ date, now: afternoon, rollover: 4, jots: 1 }));
    await waitFor(() => expect(result.current).toContain('How is Invoicing module going'));
    expect(result.current[0]).toBe('File what I jotted');
    expect(result.current).toContain('What am I late on');
    expect(result.current.some((l) => l.startsWith('Quiz me on '))).toBe(true);
    expect(result.current.at(-1)).toBe('What do I do now');
    expect(result.current.length).toBeLessThanOrEqual(5);
  });
});
