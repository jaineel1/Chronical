import { useState } from 'react';
import { FOCUS_CHARS, spanText, stageState, stateText } from '@/features/programs/stages';
import { daysBetween } from '@/lib/dates';
import { newStageRow, type StageRow } from '@/features/programs/stageForm';
import { Button, Check, Field, SectionHeader, TextInput } from '@/ui/primitives';
import { ConfirmAction, ErrorText } from '../lib/ui';

/**
 * A goal's stages in the goal editor: each in order with its dates, focus and state, a tick to close it,
 * Edit to change it and a two-step Remove. Saved with the rest of the goal.
 */
export function StagesSection({ rows, onChange, errors, today }: { rows: StageRow[]; onChange: (rows: StageRow[]) => void; errors: Record<string, string>; today: string }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const setRow = (key: string, patch: Partial<StageRow>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const toggle = (key: string, on: boolean) => setOpen((s) => {
    const next = new Set(s);
    if (on) next.add(key);
    else next.delete(key);
    return next;
  });
  const done = rows.filter((r) => r.done).length;

  return (
    <>
      <SectionHeader title="Stages" note={rows.length ? `program, ${done} of ${rows.length} done` : 'makes it a program'} />
      <div className="sec-body flex flex-col">
        {rows.length === 0 ? (
          <p className="m-0 py-2 text-ash">Split it into stages of a few weeks, each with one focus, and Claude holds you to the one you are on.</p>
        ) : null}
        <ol className="m-0 flex list-none flex-col p-0" aria-label="Stages">
          {rows.map((r, i) => {
            const n = i + 1;
            const editing = open.has(r.key) || !!errors[r.key];
            const valid = r.from && r.dueDate && r.dueDate >= r.from;
            const at = { from: r.from, dueDate: r.dueDate, doneAt: r.done ? 'x' : undefined };
            // The dates are already on the line, so a coming stage says only how soon.
            const state = !valid ? '' : stageState(at, today) === 'coming' ? `coming, in ${daysBetween(today, r.from)} days` : stateText(at, today);
            return (
              <li key={r.key} className={`flex flex-col gap-2 py-3 ${i ? 'border-t border-line' : ''}`} aria-label={`Stage ${n}`}>
                <div className="flex items-start gap-3">
                  <label className="flex min-h-11 min-w-11 cursor-pointer items-center">
                    <Check checked={r.done} onChange={(e) => setRow(r.key, { done: e.target.checked })} aria-label={`Stage ${n} done`} />
                  </label>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-2.5">
                    <span className="text-chalk">
                      Stage {n}
                      {r.title.trim() ? `, ${r.title.trim()}` : ''}
                    </span>
                    <span className="text-[13px] text-ash">
                      {[spanText({ from: r.from || undefined, dueDate: r.dueDate || undefined }), state].filter(Boolean).join(' · ')}
                    </span>
                    {r.focus.trim() && !editing ? <span className="text-ash">{r.focus.trim()}</span> : null}
                  </div>
                </div>
                {editing ? (
                  <div className="flex flex-col gap-3 pl-14">
                    <Field label={`Stage ${n} title`}>
                      <TextInput value={r.title} onChange={(e) => setRow(r.key, { title: e.target.value })} placeholder="Hold the deficit" />
                    </Field>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                      <Field label="Starts">
                        <TextInput type="date" value={r.from} onChange={(e) => setRow(r.key, { from: e.target.value })} />
                      </Field>
                      <Field label="Ends">
                        <TextInput type="date" value={r.dueDate} onChange={(e) => setRow(r.key, { dueDate: e.target.value })} />
                      </Field>
                    </div>
                    <Field label="Focus" hint="One line you can hold in your head.">
                      <TextInput value={r.focus} maxLength={FOCUS_CHARS} onChange={(e) => setRow(r.key, { focus: e.target.value })} placeholder="1,900 kcal and 10k steps a day" />
                    </Field>
                  </div>
                ) : null}
                {errors[r.key] ? <ErrorText>{errors[r.key]}</ErrorText> : null}
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pl-14">
                  {errors[r.key] ? null : (
                    <Button type="button" variant="text" onClick={() => toggle(r.key, !editing)}>
                      {editing ? 'Done editing' : `Edit stage ${n}`}
                    </Button>
                  )}
                  <ConfirmAction
                    quiet
                    label={`Remove stage ${n}`}
                    question={`Remove stage ${n}${r.title.trim() ? `, ${r.title.trim()}` : ''}? It goes when you save.`}
                    confirmLabel="Remove"
                    askingClassName="basis-full"
                    onConfirm={() => onChange(rows.filter((x) => x.key !== r.key))}
                  />
                </div>
              </li>
            );
          })}
        </ol>
        <Button
          type="button"
          variant="outline"
          className="self-start"
          onClick={() => {
            const row = newStageRow(rows, today);
            toggle(row.key, true);
            onChange([...rows, row]);
          }}
        >
          Add a stage
        </Button>
      </div>
    </>
  );
}
