import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { TODO_LIST_CHARS, TODO_TEXT_CHARS, cleanList, todoRepo } from '@/data/todoRepo';
import { useProfile } from '@/data/hooks';
import type { Todo } from '@/data/types';
import { useVoiceSession } from '@/features/console/sessionContext';
import { Button, FIELD_CLASS, Field, TextInput } from '@/ui/primitives';
import { DEFAULT_ROLLOVER_HOUR, addDays, todayKey, weekdayOf } from '@/lib/dates';
import { PRIORITY_WORD, dueWords, groupsOf, isLate, isPressing } from './lib';
import { useDoneSince, useOpenTodos } from './queries';

/** Monday of the week `day` is in. */
export function weekStart(day: string): string {
  return addDays(day, -((weekdayOf(day) + 6) % 7));
}

function AddForm({ onAdded }: { onAdded(text: string): void }) {
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return setNote('Say what it is.');
    const r = await todoRepo.add({ text: t, by: 'you' });
    setText('');
    setNote(r.added ? '' : `Already on the list: ${r.todo.text}`);
    if (r.added) onAdded(r.todo.text);
  };
  return (
    <form onSubmit={(e) => void submit(e)} className="tile flex flex-col gap-2 p-4 lg:p-5" aria-label="Add a to-do" data-testid="todo-add">
      <div className="flex gap-2">
        <TextInput
          className="min-w-0 flex-1"
          value={text}
          maxLength={TODO_TEXT_CHARS}
          placeholder="Call the bank, buy printer ink"
          aria-label="New to-do"
          onChange={(e) => setText(e.target.value)}
          data-testid="todo-add-text"
        />
        <Button type="submit" className="shrink-0" data-testid="todo-add-submit">
          Add
        </Button>
      </div>
      {note ? (
        <p className="m-0 text-[13px] text-ash" role="status">
          {note}
        </p>
      ) : null}
    </form>
  );
}

function meta(t: Todo, today: string): string {
  const p = t.priority && t.priority !== 2 ? PRIORITY_WORD[t.priority] : undefined;
  const due = dueWords(t, today);
  const line = [due, p, t.note].filter(Boolean).join(', ');
  return line ? line[0]!.toUpperCase() + line.slice(1) : '';
}

function EditRow({ todo, onDone, onRemove }: { todo: Todo; onDone(): void; onRemove(): void }) {
  const [text, setText] = useState(todo.text);
  const [due, setDue] = useState(todo.due ?? '');
  const [list, setList] = useState(todo.list ?? '');
  const [priority, setPriority] = useState(String(todo.priority ?? 2));
  const [error, setError] = useState('');
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return setError('Say what it is.');
    await todoRepo.setText(todo.id, text);
    if ((due || undefined) !== todo.due) await todoRepo.setDue(todo.id, due || undefined);
    if (cleanList(list) !== todo.list) await todoRepo.setList(todo.id, list);
    if (Number(priority) !== (todo.priority ?? 2)) await todoRepo.setPriority(todo.id, Number(priority));
    onDone();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onDone();
    }
  };
  return (
    <li className="border-t border-line py-2 first:border-t-0" data-testid="todo-edit">
      <form onSubmit={(e) => void save(e)} onKeyDown={onKey} className="flex flex-col gap-3" aria-label={`Edit ${todo.text}`}>
        <Field label="What">
          <input ref={first} className={FIELD_CLASS} value={text} maxLength={TODO_TEXT_CHARS} onChange={(e) => setText(e.target.value)} data-testid="todo-edit-text" />
        </Field>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <Field label="By, if it matters">
            <TextInput type="date" value={due} onChange={(e) => setDue(e.target.value)} data-testid="todo-edit-due" />
          </Field>
          <Field label="List">
            <TextInput value={list} maxLength={TODO_LIST_CHARS} placeholder="errands" onChange={(e) => setList(e.target.value)} data-testid="todo-edit-list" />
          </Field>
          <Field label="How much it matters">
            <select className={FIELD_CLASS} value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option value="1">Must</option>
              <option value="2">Normal</option>
              <option value="3">Whenever</option>
            </select>
          </Field>
        </div>
        {error ? (
          <p className="m-0 text-[13px] text-bad" role="alert">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Button variant="outline" type="submit" data-testid="todo-edit-save">
            Save
          </Button>
          <Button variant="text" type="button" className="min-h-11" onClick={onDone}>
            Cancel
          </Button>
          <Button variant="text" type="button" className="min-h-11" onClick={onRemove} data-testid="todo-remove">
            Remove
          </Button>
        </div>
      </form>
    </li>
  );
}

function Row({ todo, today, onEdit }: { todo: Todo; today: string; onEdit(): void }) {
  const m = meta(todo, today);
  return (
    <li className="flex items-center gap-3 border-t border-line py-1 first:border-t-0" data-testid="todo-row">
      <input type="checkbox" className="check m-0 shrink-0" checked={false} onChange={() => void todoRepo.setDone(todo.id, true)} aria-label={`Done: ${todo.text}`} />
      <button type="button" className="flex min-h-11 min-w-0 flex-1 cursor-text flex-col items-start justify-center bg-transparent p-0 text-left text-chalk" onClick={onEdit} aria-label={`Edit ${todo.text}`}>
        <span className="leading-snug">{todo.text}</span>
        {m ? <span className={`text-[13px] ${isLate(todo, today) ? 'text-bad' : 'text-ash'}`}>{m}</span> : null}
      </button>
    </li>
  );
}

function DoneWeek({ rows }: { rows: Todo[] }) {
  if (!rows.length) return null;
  return (
    <details className="tile p-4 lg:p-5" data-testid="todo-done">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
        <span className="font-display text-[17px] font-semibold">Done this week</span>
        <span className="text-[13px] text-ash">{rows.length}</span>
      </summary>
      <ul className="m-0 mt-2 flex list-none flex-col p-0">
        {rows.map((t) => (
          <li key={t.id} className="flex min-h-11 items-center gap-3 border-t border-line py-2 first:border-t-0" data-testid="todo-done-row">
            <input type="checkbox" className="check m-0 shrink-0" checked onChange={() => void todoRepo.setDone(t.id, false)} aria-label={`Not done: ${t.text}`} />
            <span className="min-w-0 flex-1 text-ash line-through decoration-1">{t.text}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** /todos: what he must do with no clock time, by list. Tick, edit in place, add by hand. No model call. */
export function TodosScreen() {
  const profile = useProfile();
  const rollover = profile?.settings?.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const today = todayKey(rollover);
  const open = useOpenTodos();
  const done = useDoneSince(weekStart(today), rollover);
  const session = useVoiceSession();
  const [editing, setEditing] = useState<string | null>(null);
  const [removed, setRemoved] = useState<Todo | null>(null);
  const [added, setAdded] = useState('');
  const pressing = (open ?? []).filter((t) => isPressing(t, today)).length;
  useShellBar('To-do', open?.length ? `${open.length} open${pressing ? `, ${pressing} due today or late` : ''}` : undefined);
  const groups = groupsOf(open ?? [], today);

  const remove = async (t: Todo) => {
    setEditing(null);
    const row = await todoRepo.remove(t.id);
    if (row) setRemoved(row);
  };
  const undo = async () => {
    if (!removed) return;
    await todoRepo.restore(removed);
    setRemoved(null);
  };

  return (
    <Page>
      <AddForm onAdded={(t) => setAdded(t)} />
      {removed ? (
        <div className="tile flex min-h-11 items-center justify-between gap-3 px-4 py-2" role="status" data-testid="todo-removed">
          <span className="min-w-0 text-[13px] text-ash">Removed: {removed.text}</span>
          <Button variant="text" type="button" className="min-h-11 shrink-0" onClick={() => void undo()} data-testid="todo-undo">
            Undo
          </Button>
        </div>
      ) : added ? (
        <p className="sr-only" role="status">
          Added: {added}
        </p>
      ) : null}
      {open === undefined ? null : groups.length ? (
        groups.map((g) => (
          <section key={g.id} className="tile flex flex-col gap-1 p-4 lg:p-5" aria-label={g.title} data-testid={`todo-group-${g.id}`}>
            <div className="flex items-baseline justify-between gap-3">
              <h2 className={`m-0 font-display text-[17px] font-semibold leading-tight ${g.id === 'late' ? 'text-bad' : ''}`}>{g.title}</h2>
              <span className="text-[13px] text-ash">{g.items.length} open</span>
            </div>
            <ul className="m-0 flex list-none flex-col p-0">
              {g.items.map((t) =>
                editing === t.id ? (
                  <EditRow key={t.id} todo={t} onDone={() => setEditing(null)} onRemove={() => void remove(t)} />
                ) : (
                  <Row key={t.id} todo={t} today={today} onEdit={() => setEditing(t.id)} />
                ),
              )}
            </ul>
          </section>
        ))
      ) : (
        <p className="m-0 px-1 text-ash" data-testid="todo-empty">
          Add the first thing you need to get done, or tell Claude: "I need to call the bank."
        </p>
      )}
      {session?.openTalk ? (
        <div>
          <Button variant="outline" type="button" onClick={() => session.openTalk?.()} data-testid="todo-talk">
            Tell Claude what needs doing
          </Button>
        </div>
      ) : null}
      <DoneWeek rows={done ?? []} />
    </Page>
  );
}
