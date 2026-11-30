/** The goal editor's stage rows, the pure part: from stored milestones, checked, and back to drafts. */
import { newId } from '@/data/ids';
import type { Milestone } from '@/data/types';
import type { MilestoneDraft } from '@/features/editors/lib/repos';
import { addDays } from '@/lib/dates';
import { FOCUS_CHARS, overlaps, stagesOf } from './stages';

export interface StageRow {
  key: string;
  id?: string;
  title: string;
  from: string;
  dueDate: string;
  focus: string;
  done: boolean;
  doneAt?: string;
}

/** A goal's stages as editor rows, in the order they run. */
export function stageRows(milestones: readonly Milestone[]): StageRow[] {
  return stagesOf(milestones).map((m) => ({
    key: m.id,
    id: m.id,
    title: m.title,
    from: m.from ?? '',
    dueDate: m.dueDate ?? '',
    focus: m.focus ?? '',
    done: !!m.doneAt,
    doneAt: m.doneAt,
  }));
}

/** A new stage: it starts the day after the last one ends (or today) and runs four weeks. */
export function newStageRow(rows: readonly StageRow[], today: string): StageRow {
  const lastEnd = rows.map((r) => r.dueDate).filter(Boolean).sort().at(-1);
  const from = lastEnd && lastEnd >= today ? addDays(lastEnd, 1) : today;
  return { key: newId(), title: '', from, dueDate: addDays(from, 27), focus: '', done: false };
}

/** Problems by row key: a title, both dates, an end on or after the start, and no overlap with another stage. */
export function stageErrors(rows: readonly StageRow[]): Record<string, string> {
  const out: Record<string, string> = {};
  rows.forEach((r, i) => {
    if (!r.title.trim()) out[r.key] = `Give stage ${i + 1} a title.`;
    else if (!r.from || !r.dueDate) out[r.key] = 'A stage needs a start and an end.';
    else if (r.dueDate < r.from) out[r.key] = 'The end comes before the start.';
    else if (r.focus.length > FOCUS_CHARS) out[r.key] = `Keep the focus to ${FOCUS_CHARS} characters.`;
    else {
      const j = rows.findIndex((o, k) => k !== i && o.from && o.dueDate && o.dueDate >= o.from && overlaps(r, o));
      if (j >= 0) out[r.key] = `It overlaps stage ${j + 1}${rows[j]!.title.trim() ? `, ${rows[j]!.title.trim()}` : ''}. Move one of them.`;
    }
  });
  return out;
}

/**
 * The rows as milestone drafts for `goalRepo.save`. Only the stage's own fields are written, so a
 * measure on a stage (now and target) is kept as it is.
 */
export function stageDrafts(rows: readonly StageRow[], now: () => string): MilestoneDraft[] {
  return rows.map((r) => ({
    id: r.id,
    title: r.title.trim(),
    from: r.from,
    dueDate: r.dueDate,
    focus: r.focus.trim() || undefined,
    doneAt: r.done ? (r.doneAt ?? now()) : undefined,
  }));
}
