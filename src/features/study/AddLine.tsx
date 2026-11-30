import { useState, type FormEvent } from 'react';
import { Button, TextInput } from '@/ui/primitives';

/** One field and an Add button; submits on Enter and clears itself. */
export function AddLine({ label, placeholder, max, onAdd, testId }: { label: string; placeholder: string; max: number; onAdd(text: string): Promise<unknown>; testId: string }) {
  const [text, setText] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    await onAdd(text);
    setText('');
  };
  return (
    <form onSubmit={(e) => void submit(e)} className="flex items-center gap-2" aria-label={label}>
      <TextInput value={text} maxLength={max} placeholder={placeholder} aria-label={label} onChange={(e) => setText(e.target.value)} data-testid={testId} />
      <Button variant="outline" type="submit" data-testid={`${testId}-submit`}>
        Add
      </Button>
    </form>
  );
}
