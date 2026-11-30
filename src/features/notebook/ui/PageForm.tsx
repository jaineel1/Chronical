import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { PAGE_BODY_CHARS, PAGE_SUMMARY_CHARS, PAGE_TITLE_CHARS } from '@/data/pageRepo';
import type { AreaId } from '@/data/types';
import { TileTitle } from '@/features/console/bits';
import { AREAS, isAreaId } from '@/lib/game/areas';
import { Button, FIELD_CLASS, Field, TextArea, TextInput } from '@/ui/primitives';

export interface PageFields {
  title: string;
  summary: string;
  area: AreaId | '';
  body: string;
}

/** Title, summary, area and body. Enter in a line field or Ctrl+Enter in the body saves; Escape cancels. */
export function PageForm({
  heading,
  initial,
  saveLabel,
  onSave,
  onCancel,
}: {
  heading: string;
  initial: PageFields;
  saveLabel: string;
  /** Resolves to an error sentence to show, or nothing when saved. */
  onSave(fields: PageFields): Promise<string | undefined>;
  onCancel(): void;
}) {
  const [f, setF] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof PageFields) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    if (!f.title.trim()) return setError('Give the page a title, like "Training program".');
    if (!f.body.trim()) return setError('Write something on the page first.');
    setBusy(true);
    const err = await onSave(f).catch((x: unknown) => (x instanceof Error ? x.message : 'That did not save. Try again.'));
    setBusy(false);
    if (err) setError(err);
  }

  function keys(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onCancel();
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void submit();
    }
  }

  return (
    <form className="tile flex flex-col gap-3 p-4 lg:p-5" onSubmit={(e) => void submit(e)} onKeyDown={keys} aria-label={heading} data-testid="page-form">
      <TileTitle>{heading}</TileTitle>
      <Field label="Title">
        <TextInput value={f.title} maxLength={PAGE_TITLE_CHARS} onChange={set('title')} placeholder="Training program" autoFocus={!initial.title} data-testid="page-title" />
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[2fr_1fr]">
        <Field label="One line about it">
          <TextInput value={f.summary} maxLength={PAGE_SUMMARY_CHARS} onChange={set('summary')} placeholder="The split and how weight goes up" />
        </Field>
        <Field label="Area">
          <select className={FIELD_CLASS} value={f.area} onChange={(e) => setF((x) => ({ ...x, area: isAreaId(e.target.value) ? e.target.value : '' }))}>
            <option value="">None</option>
            {AREAS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Page" hint={`Markdown: ## for a heading, - for a line. Ctrl+Enter saves. ${f.body.length} of ${PAGE_BODY_CHARS}.`}>
        <TextArea value={f.body} maxLength={PAGE_BODY_CHARS} onChange={set('body')} rows={18} className="min-h-[50vh]" autoFocus={!!initial.title} data-testid="page-text" />
      </Field>
      {error ? (
        <p className="m-0 text-[13px] text-bad" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={busy} data-testid="page-save">
          {saveLabel}
        </Button>
        <Button variant="text" type="button" className="min-h-11" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
