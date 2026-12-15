/**
 * A line from outside that says what was pushed to a repository on a day:
 *
 *   push 2026-12-14 jaineel1/carecaysuite 9 | feat(ceramic): deal pricing; fix(build): type-check
 *
 * It is filed as a row with no model call and no jot. Anything that does not start with "push" and a
 * date is not ours (null); a push line that cannot be read is refused, so it is never kept as a jot either.
 */
import { PUSH_MAX_COMMITS, cleanRepo, pushRepo } from '@/data/pushRepo';
import { addDays } from '@/lib/dates';

export interface PushLine {
  date: string;
  repo: string;
  commits: number;
  text?: string;
}

/** How far back a push line may reach. */
export const PUSH_BACK_DAYS = 400;

export function parsePushLine(text: string, today: string): PushLine | 'refused' | null {
  const t = text.trim();
  // Ours only when a date follows the word: "push the meeting to Friday" is his own line and stays one.
  if (!/^push\s+\d{4}-\d{2}-\d{2}(\s|$)/i.test(t)) return null;
  const m = /^push\s+(\d{4}-\d{2}-\d{2})\s+(\S+)\s+(\d{1,5})\s*(?:\|\s*(.*))?$/i.exec(t);
  if (!m) return 'refused';
  const [, date, rawRepo, n, rest] = m;
  const repo = cleanRepo(rawRepo);
  const commits = Number(n);
  const real = !!date && !Number.isNaN(new Date(`${date}T12:00:00`).getTime());
  if (!repo || !real || date! > today || date! < addDays(today, -PUSH_BACK_DAYS) || commits < 1 || commits > PUSH_MAX_COMMITS) return 'refused';
  return { date: date!, repo, commits, ...(rest?.trim() ? { text: rest.trim() } : {}) };
}

/** Files a push line. Null when the text is not one; otherwise what happened (ok false when refused). */
export async function applyPushLine(text: string, at: { today: string }): Promise<{ ok: boolean; project?: string; changed?: boolean } | null> {
  const line = parsePushLine(text, at.today);
  if (line === null) return null;
  if (line === 'refused') return { ok: false };
  const r = await pushRepo.put(line.repo, line.date, line.commits, line.text);
  return { ok: true, project: r.project.name, changed: r.changed };
}
