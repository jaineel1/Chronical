/** Live reads for the to-do screen. */
import { useLiveQuery } from 'dexie-react-hooks';
import { todoRepo } from '@/data/todoRepo';
import type { Todo } from '@/data/types';

export function useOpenTodos(): Todo[] | undefined {
  return useLiveQuery(() => todoRepo.open(), []);
}

export function useDoneSince(day: string, rolloverHour: number): Todo[] | undefined {
  return useLiveQuery(() => todoRepo.doneSince(day, rolloverHour), [day, rolloverHour]);
}
