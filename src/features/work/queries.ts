/** Live reads for the Work screens, and the remove-with-undo flow for a session. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useProfile } from '@/data/hooks';
import { projectRepo, type ProjectWithTotals } from '@/data/projectRepo';
import { pushRepo, summarise, type PushSummary } from '@/data/pushRepo';
import type { Push, WorkSession } from '@/data/types';
import { addDays, todayKey } from '@/lib/dates';

/** How long "Undo" stays after a session is removed. */
export const UNDO_MS = 8000;

/** Today's game day, moving on at the rollover while the screen is open. */
export function useToday(): string {
  const profile = useProfile();
  const rollover = profile?.settings.rolloverHour;
  const [today, setToday] = useState(() => todayKey(rollover));
  useEffect(() => {
    setToday(todayKey(rollover));
    const t = setInterval(() => setToday(todayKey(rollover)), 60_000);
    return () => clearInterval(t);
  }, [rollover]);
  return today;
}

/** Projects with their hours, in need order. Undefined while loading. */
export function useProjects(today: string, archived = false): ProjectWithTotals[] | undefined {
  return useLiveQuery(() => projectRepo.list(today, { archived }), [today, archived]);
}

/** One project with its totals and sessions; null when there is none by that id. */
export function useProject(id: string | undefined, today: string): { totals: ProjectWithTotals; sessions: WorkSession[] } | null | undefined {
  return useLiveQuery(async () => {
    const p = id ? await projectRepo.get(id) : undefined;
    if (!p) return null;
    const totals = (await projectRepo.list(today, { archived: !!p.archivedAt })).find((t) => t.project.id === p.id);
    if (!totals) return null;
    return { totals, sessions: await projectRepo.forProject(p.id) };
  }, [id, today]);
}

/** Remove a session, and offer to put it back for a few seconds. */
export function useRemoveSession(): { removed: WorkSession | null; remove(id: string): Promise<void>; undo(): Promise<void> } {
  const [removed, setRemoved] = useState<WorkSession | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const remove = useCallback(async (id: string) => {
    const row = await projectRepo.removeSession(id);
    if (!row) return;
    setRemoved(row);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setRemoved(null), UNDO_MS);
  }, []);
  const undo = useCallback(async () => {
    if (!removed) return;
    window.clearTimeout(timer.current);
    await projectRepo.restoreSession(removed);
    setRemoved(null);
  }, [removed]);
  return { removed, remove, undo };
}

/** What was pushed to each project's repository in the last 14 days, by project id. */
export function usePushSummaries(today: string): Map<string, PushSummary> | undefined {
  return useLiveQuery(async () => {
    const by = new Map<string, Push[]>();
    for (const p of await pushRepo.between(addDays(today, -13), today)) by.set(p.projectId, [...(by.get(p.projectId) ?? []), p]);
    return new Map([...by].map(([id, list]) => [id, summarise(list, today)]));
  }, [today]);
}

/** A project's push days, newest first. */
export function usePushes(projectId: string | undefined): Push[] | undefined {
  return useLiveQuery(async () => (projectId ? (await pushRepo.forProject(projectId)).reverse() : []), [projectId]);
}
