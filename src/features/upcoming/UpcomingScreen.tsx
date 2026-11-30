import { useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { DATED_PERSON_CHARS, DATED_TEXT_CHARS, closedDated, datedRepo } from '@/data/datedRepo';
import { useProfile } from '@/data/hooks';
import { AREA_IDS, DATED_KINDS, type AreaId, type DatedItem, type DatedKind } from '@/data/types';
import { Sheet } from '@/features/console/ui/Sheet';
import { Button, Field, FIELD_CLASS, TextInput } from '@/ui/primitives';
import { DEFAULT_ROLLOVER_HOUR, todayKey } from '@/lib/dates';
import { sectionsOf } from './horizon';
import { MAX_HOURS } from './part';
import { useAllDated } from './queries';
import { dayShort, hoursOf, hoursText, timeOf, whenWords } from './when';

/** The form's values, as typed. */
interface Draft {
  text: string;
  date: string;
  time: string;
  kind: DatedKind;
  hours: string;
  person: string;
  area: AreaId | '';
}

const blank = (date: string): Draft => ({ text: '', date, time: '', kind: 'deadline', hours: '', person: '', area: '' });

function fromItem(i: DatedItem): Draft {
  return { text: i.text, date: i.date, time: i.time ?? '', kind: i.kind, hours: i.hoursLeft !== undefined ? String(i.hoursLeft) : '', person: i.person ?? '', area: i.area ?? '' };
}

/** The draft as fields to store, or the sentence that says what is wrong. */
export function readDraft(d: Draft): { ok: true; value: { text: string; date: string; time?: string; kind: DatedKind; hoursLeft?: number; person?: string; area?: AreaId } } | { ok: false; error: string } {
  const text = d.text.trim();
  if (!text) return { ok: false, error: 'Say what it is.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return { ok: false, error: 'Pick a date.' };
  const time = d.time.trim() ? timeOf(d.time) : undefined;
  if (d.time.trim() && !time) return { ok: false, error: 'The time should look like 09:30.' };
  let hoursLeft: number | undefined;
  if (d.hours.trim()) {
    const n = Number(d.hours.replace(',', '.'));
    if (!Number.isFinite(n) || n < 0 || n > MAX_HOURS) return { ok: false, error: `Hours go from 0 to ${MAX_HOURS}.` };
    hoursLeft = n;
  }
  return { ok: true, value: { text, date: d.date, time, kind: d.kind, hoursLeft, person: d.person.trim() || undefined, area: d.area || undefined } };
}

const KIND_LABEL: Record<DatedKind, string> = { exam: 'Exam', deadline: 'Deadline', event: 'Event', bill: 'Bill', 'follow-up': 'Follow-up', other: 'Other' };

function KindSelect({ value, onChange }: { value: DatedKind; onChange(v: DatedKind): void }) {
  return (
    <select className={FIELD_CLASS} value={value} onChange={(e) => onChange(e.target.value as DatedKind)}>
      {DATED_KINDS.map((k) => (
        <option key={k} value={k}>
          {KIND_LABEL[k]}
        </option>
      ))}
    </select>
  );
}

function AddForm({ today }: { today: string }) {
  const [d, setD] = useState<Draft>(() => blank(today));
  const [error, setError] = useState('');
  const [added, setAdded] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = readDraft(d);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    const item = await datedRepo.add(r.value);
    setError('');
    setAdded(`Added: ${item.text}, ${dayShort(item.date)}`);
    setD(blank(today));
  };
  return (
    <form onSubmit={(e) => void submit(e)} className="tile flex flex-col gap-3 p-4 lg:p-5" aria-label="Add something with a date" data-testid="upcoming-add">
      <h2 className="m-0 font-display text-[17px] font-semibold leading-tight">Add something with a date</h2>
      <Field label="What">
        <TextInput value={d.text} maxLength={DATED_TEXT_CHARS} placeholder="OS mid-sem, client booking page, phone bill" onChange={(e) => setD({ ...d, text: e.target.value })} data-testid="add-text" />
      </Field>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Field label="Date">
          <TextInput type="date" value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} data-testid="add-date" />
        </Field>
        <Field label="Time, if fixed">
          <TextInput type="time" value={d.time} onChange={(e) => setD({ ...d, time: e.target.value })} data-testid="add-time" />
        </Field>
        <Field label="Kind">
          <KindSelect value={d.kind} onChange={(kind) => setD({ ...d, kind })} />
        </Field>
        <Field label="Hours of work">
          <TextInput inputMode="decimal" value={d.hours} placeholder="6" onChange={(e) => setD({ ...d, hours: e.target.value })} data-testid="add-hours" />
        </Field>
      </div>
      {error ? (
        <p className="m-0 text-[13px] text-bad" role="alert">
          {error}
        </p>
      ) : added ? (
        <p className="m-0 text-[13px] text-ash" role="status">
          {added}
        </p>
      ) : null}
      <div>
        <Button type="submit" data-testid="add-submit">
          Add
        </Button>
      </div>
    </form>
  );
}

function meta(i: DatedItem, today: string): string {
  const when = whenWords(i.date, today, i.time);
  const full = `${dayShort(i.date)}${i.time ? ` ${i.time}` : ''}`;
  // "Today 10:00, Thu 26 Nov"; "Mon 30 Nov" (a weekday alone would say it twice); "Tue 8 Dec 09:30, in 12 days".
  const day = when.startsWith('Today') || when.startsWith('Tomorrow') ? `${when}, ${dayShort(i.date)}` : when.startsWith('in ') || when.endsWith('late') ? `${full}, ${when}` : full;
  return [KIND_LABEL[i.kind], day, i.hoursLeft !== undefined ? `${hoursText(i.hoursLeft)} left` : '', i.person ? `with ${i.person}` : ''].filter(Boolean).join(', ');
}

function Row({ item, today, onEdit, onMove }: { item: DatedItem; today: string; onEdit(): void; onMove(): void }) {
  const late = item.date < today;
  return (
    <li className="flex flex-col border-t border-line pt-1 first:border-t-0" data-testid="dated-row">
      <label className="flex min-h-11 cursor-pointer items-start gap-3 pt-1">
        <input type="checkbox" className="check m-0 mt-0.5 shrink-0" checked={false} onChange={() => void datedRepo.setDone(item.id, true)} aria-label={`Done: ${item.text}`} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="leading-snug">{item.text}</span>
          <span className={`text-[13px] ${late ? 'text-bad' : 'text-ash'}`}>{meta(item, today)}</span>
        </span>
      </label>
      <span className="flex flex-wrap gap-x-5 pl-9">
        <Button variant="text" type="button" className="min-h-11" onClick={onEdit} aria-label={`Edit ${item.text}`}>
          Edit
        </Button>
        <Button variant="text" type="button" className="min-h-11" onClick={onMove} aria-label={`Move ${item.text}`}>
          Move
        </Button>
        <Button variant="text" type="button" className="min-h-11" onClick={() => void datedRepo.drop(item.id)} aria-label={`Drop ${item.text}`}>
          Drop
        </Button>
      </span>
    </li>
  );
}

function EditSheet({ item, onClose }: { item: DatedItem; onClose(): void }) {
  const [d, setD] = useState<Draft>(() => fromItem(item));
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const r = readDraft(d);
    if (!r.ok) return setError(r.error);
    await datedRepo.update(item.id, r.value);
    onClose();
  };
  return (
    <Sheet title="Edit" onClose={onClose} testId="dated-edit">
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-3">
        <Field label="What">
          <TextInput value={d.text} maxLength={DATED_TEXT_CHARS} onChange={(e) => setD({ ...d, text: e.target.value })} data-testid="edit-text" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date">
            <TextInput type="date" value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} />
          </Field>
          <Field label="Time, if fixed">
            <TextInput type="time" value={d.time} onChange={(e) => setD({ ...d, time: e.target.value })} />
          </Field>
          <Field label="Kind">
            <KindSelect value={d.kind} onChange={(kind) => setD({ ...d, kind })} />
          </Field>
          <Field label="Hours of work left">
            <TextInput inputMode="decimal" value={d.hours} onChange={(e) => setD({ ...d, hours: e.target.value })} data-testid="edit-hours" />
          </Field>
          <Field label="With">
            <TextInput value={d.person} maxLength={DATED_PERSON_CHARS} onChange={(e) => setD({ ...d, person: e.target.value })} />
          </Field>
          <Field label="Life area">
            <select className={FIELD_CLASS} value={d.area} onChange={(e) => setD({ ...d, area: e.target.value as AreaId | '' })}>
              <option value="">None</option>
              {AREA_IDS.map((a) => (
                <option key={a} value={a}>
                  {a[0]!.toUpperCase() + a.slice(1)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {error ? (
          <p className="m-0 text-[13px] text-bad" role="alert">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" type="submit" data-testid="edit-save">
            Save
          </Button>
          <Button variant="text" type="button" className="min-h-11" onClick={onClose}>
            Cancel
          </Button>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4">
          {confirm ? (
            <>
              <span className="text-[13px] text-ash">Delete for good? Drop keeps it in the history.</span>
              <Button
                variant="outline"
                type="button"
                onClick={() => {
                  void datedRepo.remove(item.id);
                  onClose();
                }}
                data-testid="edit-delete-yes"
              >
                Delete for good
              </Button>
              <Button variant="text" type="button" className="min-h-11" onClick={() => setConfirm(false)}>
                Keep it
              </Button>
            </>
          ) : (
            <Button variant="text" type="button" className="min-h-11" onClick={() => setConfirm(true)} data-testid="edit-delete">
              Delete
            </Button>
          )}
        </div>
      </form>
    </Sheet>
  );
}

function MoveSheet({ item, onClose }: { item: DatedItem; onClose(): void }) {
  const [date, setDate] = useState(item.date);
  const [time, setTime] = useState(item.time ?? '');
  const [error, setError] = useState('');
  const move = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError('Pick a date.');
    const t = time.trim() ? timeOf(time) : undefined;
    if (time.trim() && !t) return setError('The time should look like 09:30.');
    await datedRepo.update(item.id, { date, time: t });
    onClose();
  };
  return (
    <Sheet title={`Move: ${item.text}`} onClose={onClose} testId="dated-move">
      <form onSubmit={(e) => void move(e)} className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="New date">
            <TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} data-testid="move-date" />
          </Field>
          <Field label="Time, if fixed">
            <TextInput type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
        </div>
        {error ? (
          <p className="m-0 text-[13px] text-bad" role="alert">
            {error}
          </p>
        ) : null}
        <div>
          <Button variant="outline" type="submit" data-testid="move-save">
            Move
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

function Closed() {
  const rows = useLiveQuery(() => closedDated(30), []);
  if (!rows?.length) return null;
  return (
    <details className="tile p-4 lg:p-5" data-testid="dated-closed">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
        <span className="font-display text-[17px] font-semibold">Done and dropped</span>
        <span className="text-[13px] text-ash">last {rows.length}</span>
      </summary>
      <ul className="m-0 mt-2 flex list-none flex-col p-0">
        {rows.map((i) => (
          <li key={i.id} className="flex min-h-11 items-center gap-3 border-t border-line py-2 first:border-t-0">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-ash line-through decoration-1">{i.text}</span>
              <span className="text-[13px] text-ash">
                {i.doneAt ? 'Done' : 'Dropped'}, was {dayShort(i.date)}
              </span>
            </span>
            <Button variant="text" type="button" className="min-h-11 shrink-0" onClick={() => void datedRepo.setDone(i.id, false)} aria-label={`Bring back ${i.text}`}>
              Bring back
            </Button>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** /upcoming: everything with a date, by week, with add, edit, move, tick, drop and delete. No model call. */
export function UpcomingScreen() {
  const profile = useProfile();
  const today = todayKey(profile?.settings?.rolloverHour ?? DEFAULT_ROLLOVER_HOUR);
  const all = useAllDated();
  const [editing, setEditing] = useState<{ id: string; mode: 'edit' | 'move' } | null>(null);
  const open = (all ?? []).filter((i) => !i.doneAt && !i.droppedAt);
  const sections = sectionsOf(open, today);
  const total = hoursOf(open);
  useShellBar('Coming up', open.length ? `${open.length} open${total ? `, ${hoursText(total)} of work` : ''}` : undefined);
  const target = editing ? (all ?? []).find((i) => i.id === editing.id) : undefined;

  return (
    <Page>
      <AddForm today={today} />
      {all === undefined ? null : sections.length ? (
        sections.map((s) => (
          <section key={s.id} className="tile flex flex-col gap-1 p-4 lg:p-5" aria-label={s.title} data-testid={`dated-section-${s.id}`}>
            <div className="flex items-baseline justify-between gap-3">
              <h2 className={`m-0 font-display text-[17px] font-semibold leading-tight ${s.id === 'late' ? 'text-bad' : ''}`}>{s.title}</h2>
              <span className="text-[13px] text-ash">{s.hours ? `${hoursText(s.hours)} of work` : `${s.items.length} open`}</span>
            </div>
            <ul className="m-0 flex list-none flex-col p-0">
              {s.items.map((i) => (
                <Row key={i.id} item={i} today={today} onEdit={() => setEditing({ id: i.id, mode: 'edit' })} onMove={() => setEditing({ id: i.id, mode: 'move' })} />
              ))}
            </ul>
          </section>
        ))
      ) : (
        <p className="m-0 px-1 text-ash" data-testid="upcoming-empty">
          Nothing open with a date. Add one above, or tell Claude about an exam, a deadline or a bill.
        </p>
      )}
      <Closed />
      {target && editing?.mode === 'edit' ? <EditSheet item={target} onClose={() => setEditing(null)} /> : null}
      {target && editing?.mode === 'move' ? <MoveSheet item={target} onClose={() => setEditing(null)} /> : null}
    </Page>
  );
}
