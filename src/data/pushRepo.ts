/**
 * Days of commits pushed to a project's GitHub repository. One row per repository and game day, written
 * from an inbox line (`src/features/work/pushLine.ts`): the same day sent again replaces its row. A
 * repository belongs to the project that names it (`Project.repo`), else the one whose link or name is
 * that repository, else a new project made for it.
 */
import { db } from './db';
import { patch, stamp } from './repo';
import type { Project, Push } from './types';
import { addDays } from '@/lib/dates';

export const PUSH_TEXT_CHARS = 420;
export const PUSH_MAX_COMMITS = 2000;
const REPO = /^[A-Za-z0-9][\w.-]{0,59}\/[\w.-]{1,100}$/;

/** 'owner/name' as GitHub writes it, from that or from a github.com address; undefined when it is neither. */
export function cleanRepo(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().replace(/^https?:\/\/(www\.)?github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
  return REPO.test(s) ? s : undefined;
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The project a repository's pushes belong to, among `projects`; one that is not put away wins. */
export function projectOf(repo: string, projects: readonly Project[]): Project | undefined {
  const r = repo.toLowerCase();
  const name = plain(repo.split('/')[1] ?? '');
  const live = [...projects].sort((a, b) => Number(!!a.archivedAt) - Number(!!b.archivedAt));
  return (
    live.find((p) => p.repo?.toLowerCase() === r) ??
    live.find((p) => (p.link ?? '').toLowerCase().replace(/\.git$/, '').replace(/\/+$/, '').endsWith(`github.com/${r}`)) ??
    live.find((p) => name.length > 2 && plain(p.name) === name)
  );
}

export interface PushSummary {
  /** Commits in the 7 days ending today. */
  week: number;
  /** Days with a push in those 7 days. */
  days: number;
  last?: Push;
}

export function summarise(pushes: readonly Push[], today: string): PushSummary {
  const from = addDays(today, -6);
  const recent = pushes.filter((p) => p.date >= from && p.date <= today);
  const last = [...pushes].filter((p) => p.date <= today).sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  return { week: recent.reduce((n, p) => n + p.commits, 0), days: recent.length, last };
}

export const pushRepo = {
  /** Files one day of a repository. Returns the row, its project, and what happened. */
  async put(repo: string, date: string, commits: number, text?: string): Promise<{ push: Push; project: Project; madeProject: boolean; changed: boolean }> {
    return db.transaction('rw', db.projects, db.pushes, async () => {
      let project = projectOf(repo, await db.projects.toArray());
      let madeProject = false;
      if (!project) {
        project = stamp<Project>({ name: repo.split('/')[1] ?? repo, link: `https://github.com/${repo}`, repo });
        await db.projects.put(project);
        madeProject = true;
      } else if (project.repo?.toLowerCase() !== repo.toLowerCase()) {
        project = (await patch<Project>(db.projects, project.id, { repo })) ?? project;
      }
      const clean = text?.replace(/\s+/g, ' ').trim().slice(0, PUSH_TEXT_CHARS) || undefined;
      const old = (await db.pushes.where('date').equals(date).toArray()).find((p) => p.repo.toLowerCase() === repo.toLowerCase());
      if (old) {
        const changed = old.commits !== commits || (old.text ?? '') !== (clean ?? '') || old.projectId !== project.id;
        const push = changed ? ((await patch<Push>(db.pushes, old.id, { commits, text: clean, projectId: project.id })) ?? old) : old;
        return { push, project, madeProject, changed };
      }
      const push = stamp<Push>({ projectId: project.id, repo, date, commits, ...(clean ? { text: clean } : {}) });
      await db.pushes.put(push);
      return { push, project, madeProject, changed: true };
    });
  },

  /** A project's push days, oldest first. */
  async forProject(projectId: string): Promise<Push[]> {
    return db.pushes.where('projectId').equals(projectId).sortBy('date');
  },

  /** Every push day from `from` to `to`, oldest first. */
  async between(from: string, to: string): Promise<Push[]> {
    return db.pushes.where('date').between(from, to, true, true).sortBy('date');
  },
};
