import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { SESSION_MAX_MINUTES, SESSION_TEXT_CHARS, cleanMinutes } from '@/data/projectRepo';
import { Button, TextInput } from '@/ui/primitives';

export interface SessionValues {
  date: string;
  minutes: number;
  text: string;
}

/** Hours and minutes from what he typed: '90', '1:30', '1.5h', '2 h', '45m'. Undefined when unreadable. */
export function minutesTyped(v: string): number | undefined {
  const s = v.trim().toLowerCase().replace(/\s+/g, '');
  if (!s) return undefined;
  const hm = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (hm) return cleanMinutes(Number(hm[1]) * 60 + Number(hm[2]));
  const h = /^(\d+(?:[.,]\d+)?)h(?:(\d{1,2})m?)?$/.exec(s);
  if (h) return cleanMinutes(Number(h[1]!.replace(',', '.')) * 60 + Number(h[2] ?? 0));
  const m = /^(\d+)(?:m|min|mins)?$/.exec(s);
  return m ? cleanMinutes(Number(m[1])) : undefined;
}

/**
 * One session to add or fix in place: how long, the day, what got done. Enter saves, Escape cancels.
 * Time as minutes ('90'), hours and minutes ('1:30') or hours ('1.5h').
 */
export function SessionForm({
  initial,
  onSave,
  onCancel,
  onRemove,
  saveLabel = 'Save',
}: {
  initial: { date: string; minutes?: number; text?: string };
  onSave(values: SessionValues): Promise<void>;
  onCancel(): void;
  onRemove?(): void;
  saveLabel?: string;
}) {
  const [time, setTime] = useState(initial.minutes !== undefined ? String(initial.minutes) : '');
  const [date, setDate] = useState(initial.date);
  const [text, setText] = useState(initial.text ?? '');
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const minutes = minutesTyped(time);
    if (minutes === undefined) {
      setError(`Enter the time as minutes (90) or hours (1:30), up to ${SESSION_MAX_MINUTES / 60} hours.`);
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError('Pick the day.');
      return;
    }
    setError(null);
    try {
      await onSave({ date, minutes, text: text.trim() });
    } catch {
      setError('That session was not saved. Try once more.');
    }
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onCancel();
    }
  }

  return (
    <form className="flex flex-col gap-3 py-2" onSubmit={(e) => void submit(e)} onKeyDown={onKey} data-testid="session-form">
      <div className="flex flex-wrap gap-2">
        <label className="flex min-w-[7rem] flex-1 flex-col gap-1.5">
          <span className="text-[13px] text-ash">Minutes, or h:mm</span>
          <TextInput inputMode="text" value={time} onChange={(e) => setTime(e.target.value)} autoFocus data-testid="session-minutes" />
        </label>
        <label className="flex min-w-[8rem] flex-1 flex-col gap-1.5">
          <span className="text-[13px] text-ash">Day</span>
          <TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} data-testid="session-date" />
        </label>
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] text-ash">What got done</span>
        <TextInput value={text} maxLength={SESSION_TEXT_CHARS} onChange={(e) => setText(e.target.value)} data-testid="session-text" />
      </label>
      {error ? (
        <p className="m-0 text-[14px] text-bad" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" variant="outline" data-testid="session-save">
          {saveLabel}
        </Button>
        <Button type="button" variant="text" className="min-h-11" onClick={onCancel}>
          Cancel
        </Button>
        {onRemove ? (
          <Button type="button" variant="text" className="ml-auto min-h-11" onClick={onRemove} data-testid="session-remove">
            Remove
          </Button>
        ) : null}
      </div>
    </form>
  );
}
