import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { SPEND_CATEGORY_CHARS, SPEND_TEXT_CHARS, cleanAmount } from '@/data/spendRepo';
import type { Spend } from '@/data/types';
import { Button, Chip, TextInput } from '@/ui/primitives';

export interface LineValues {
  date: string;
  amount: number;
  kind: Spend['kind'];
  category?: string;
  text?: string;
}

/**
 * One money line to add or fix in place: amount, out or in, his category word, what it was, the day.
 * Enter saves, Escape cancels. The amount must be above ₹0; nothing else is needed.
 */
export function LineForm({
  initial,
  onSave,
  onCancel,
  onRemove,
  saveLabel = 'Save',
}: {
  initial: Partial<LineValues> & { date: string };
  onSave(values: LineValues): Promise<void>;
  onCancel(): void;
  onRemove?(): void;
  saveLabel?: string;
}) {
  const [amount, setAmount] = useState(initial.amount !== undefined ? String(initial.amount) : '');
  const [kind, setKind] = useState<Spend['kind']>(initial.kind ?? 'out');
  const [category, setCategory] = useState(initial.category ?? '');
  const [text, setText] = useState(initial.text ?? '');
  const [date, setDate] = useState(initial.date);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const n = cleanAmount(amount);
    if (n === undefined) {
      setError('Enter an amount above ₹0, up to ₹1,00,00,000.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError('Pick the day it went.');
      return;
    }
    setError(null);
    try {
      await onSave({ date, amount: n, kind, category: category.trim() || undefined, text: text.trim() || undefined });
    } catch {
      setError('That line was not saved. Try once more.');
    }
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onCancel();
    }
  }

  return (
    <form className="flex flex-col gap-3 py-2" onSubmit={(e) => void submit(e)} onKeyDown={onKey} data-testid="money-form">
      <div className="flex flex-wrap gap-2">
        <label className="flex min-w-[8rem] flex-1 flex-col gap-1.5">
          <span className="text-[13px] text-ash">Amount in rupees</span>
          <TextInput inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus data-testid="money-amount" />
        </label>
        <label className="flex min-w-[8rem] flex-1 flex-col gap-1.5">
          <span className="text-[13px] text-ash">Day</span>
          <TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} data-testid="money-date" />
        </label>
      </div>
      <div className="flex gap-2" role="group" aria-label="Out or in">
        <Chip active={kind === 'out'} onClick={() => setKind('out')}>
          Went out
        </Chip>
        <Chip active={kind === 'in'} onClick={() => setKind('in')}>
          Came in
        </Chip>
      </div>
      <div className="flex flex-wrap gap-2">
        <label className="flex min-w-[8rem] flex-1 flex-col gap-1.5">
          <span className="text-[13px] text-ash">Category</span>
          <TextInput value={category} maxLength={SPEND_CATEGORY_CHARS} placeholder="food, fuel, rent" onChange={(e) => setCategory(e.target.value)} data-testid="money-category" />
        </label>
        <label className="flex min-w-[10rem] flex-[2] flex-col gap-1.5">
          <span className="text-[13px] text-ash">What it was</span>
          <TextInput value={text} maxLength={SPEND_TEXT_CHARS} onChange={(e) => setText(e.target.value)} data-testid="money-text" />
        </label>
      </div>
      {error ? (
        <p className="m-0 text-[14px] text-bad" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" variant="outline" data-testid="money-save">
          {saveLabel}
        </Button>
        <Button type="button" variant="text" className="min-h-11" onClick={onCancel}>
          Cancel
        </Button>
        {onRemove ? (
          <Button type="button" variant="text" className="ml-auto min-h-11" onClick={onRemove} data-testid="money-remove">
            Remove
          </Button>
        ) : null}
      </div>
    </form>
  );
}
