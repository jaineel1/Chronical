import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { TRACKER_NOTE_CHARS, trackerRepo, type TrackerReading } from '@/data/trackerRepo';
import type { Tracker } from '@/data/types';
import { TileTitle } from '@/features/console/bits';
import { addDays } from '@/lib/dates';
import { BackLink, Button, Chip, Field, TextInput } from '@/ui/primitives';
import { dayLabel, dayName, fmtNum, paceText, trendText, withUnit } from '../lib/format';
import { BUILTINS, type TrackerSummary } from '../lib/load';
import { chartPoints, monthTotal } from '../lib/series';
import { valueOf } from '../part';
import { useToday, useTrackerSummary } from '../queries';
import { LineChart } from './LineChart';
import { TrackerSettings } from './TrackerSettings';

type Range = 30 | 90 | 'all';
const RANGES: { id: Range; label: string }[] = [
  { id: 30, label: '30 days' },
  { id: 90, label: '90 days' },
  { id: 'all', label: 'All' },
];
const FIRST_READINGS = 40;

/** A reading's value as he typed it, checked: a number within ±1e9 on a day that is not ahead. */
export function checkReading(value: string, date: string, today: string): { value: number; date: string } | string {
  const v = valueOf(value);
  if (v === undefined) return 'Write the number first.';
  if (v === null) return `${value.trim()} is not a number. Write it like 70 or 72.5.`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Pick a day.';
  if (date > today) return 'A reading cannot be for a day ahead.';
  return { value: v, date };
}

export function TrackerDetail() {
  const { id } = useParams();
  const today = useToday();
  const s = useTrackerSummary(id, today);
  useShellBar(s?.tracker.name ?? 'Tracker', s?.tracker.archivedAt ? 'Archived' : s?.tracker.unit);
  if (s === undefined) return <Page>{null}</Page>;
  if (s === null) {
    return (
      <Page>
        <p className="m-0 text-ash">This tracker is not here any more.</p>
        <BackLink to="/trackers">All trackers</BackLink>
      </Page>
    );
  }
  return <Detail key={s.tracker.id} s={s} today={today} />;
}

function Detail({ s, today }: { s: TrackerSummary; today: string }) {
  const t = s.tracker;
  const [range, setRange] = useState<Range>(90);
  const points = chartPoints(s.days, today, range, { sum: t.sum });
  const from = range === 'all' ? (points[0]?.date ?? today) : addDays(today, -(range - 1));
  const source = t.source ? BUILTINS.find((b) => b.source === t.source) : undefined;

  return (
    <Page>
      <BackLink to="/trackers">All trackers</BackLink>

      <section className="tile flex flex-col gap-3 p-4 lg:p-5" aria-label="Chart">
        <TileTitle note={t.sum ? 'totals per week' : undefined}>{t.name}</TileTitle>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Range">
          {RANGES.map((r) => (
            <Chip key={r.label} active={range === r.id} onClick={() => setRange(r.id)}>
              {r.label}
            </Chip>
          ))}
        </div>
        <LineChart points={points} from={from} to={today} target={t.sum ? undefined : t.target} unit={t.unit} />
        <Facts s={s} today={today} />
      </section>

      {source ? (
        <section className="tile flex flex-col gap-2 p-4 lg:p-5" aria-label="Where the readings come from">
          <TileTitle>From the day log</TileTitle>
          <p className="m-0 text-ash">
            {t.name} comes from each day's {source.name.toLowerCase()} number. Tell Claude, or fill it in on Campfire; it shows here the same day.
          </p>
        </section>
      ) : (
        <AddReading tracker={t} today={today} />
      )}

      <Readings s={s} today={today} />
      <TrackerSettings key={t.id} tracker={t} today={today} />
    </Page>
  );
}

function Facts({ s, today }: { s: TrackerSummary; today: string }) {
  const t = s.tracker;
  const rows: [string, string][] = [];
  rows.push(['Last', s.last ? `${withUnit(s.last.value, t.unit)}, ${dayLabel(s.last.date, today)}${s.last.note ? `, ${s.last.note}` : ''}` : 'No readings yet']);
  if (t.sum) rows.push(['This month', withUnit(monthTotal(s.days, today), t.unit)]);
  if (s.best) rows.push([t.sum ? 'Best week' : 'Best', `${withUnit(s.best.value, t.unit)}, ${t.sum ? 'week of ' : ''}${dayName(s.best.date)}`]);
  if (s.days.length > 1 || (t.sum && s.days.length)) rows.push(['Trend', trendText(s.trend, t.unit)]);
  const pace = paceText(s.pace, t.unit, today);
  if (pace) rows.push(['Pace', pace.charAt(0).toUpperCase() + pace.slice(1)]);
  else rows.push(['Target', 'None yet. Set one below, or tell Claude the number and the date.']);
  if (s.stalled) rows.push(['Note', 'No gain in the last 3 sessions']);
  return (
    <dl className="m-0 flex flex-col" data-testid="tracker-facts">
      {rows.map(([k, v]) => (
        <div key={k} className="flex flex-col gap-0.5 border-t border-line py-2.5 first:border-t-0 sm:flex-row sm:gap-4">
          <dt className="shrink-0 text-[13px] text-ash sm:w-24">{k}</dt>
          <dd className="m-0 min-w-0" data-testid={`fact-${k.toLowerCase().replace(/\s+/g, '-')}`}>
            {v}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function AddReading({ tracker, today }: { tracker: Tracker; today: string }) {
  const [value, setValue] = useState('');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = checkReading(value, date, today);
    if (typeof r === 'string') {
      setError(r);
      setSaved('');
      return;
    }
    await trackerRepo.addEntry(tracker.id, { date: r.date, value: r.value, note });
    setError('');
    setSaved(`Kept ${withUnit(r.value, tracker.unit)} for ${dayLabel(r.date, today)}.`);
    setValue('');
    setNote('');
  }

  return (
    <form className="tile flex flex-col gap-3 p-4 lg:p-5" onSubmit={(e) => void submit(e)} aria-label="Add a reading" data-testid="add-reading">
      <TileTitle>Add a reading</TileTitle>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_1fr_2fr]">
        <Field label={tracker.unit ? `Value (${tracker.unit})` : 'Value'}>
          <TextInput inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="70" />
        </Field>
        <Field label="Day">
          <TextInput type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <div className="col-span-2 sm:col-span-1">
          <Field label="Note">
            <TextInput value={note} maxLength={TRACKER_NOTE_CHARS} onChange={(e) => setNote(e.target.value)} placeholder="6 6 5" />
          </Field>
        </div>
      </div>
      {error ? <p className="m-0 text-[13px] text-bad">{error}</p> : null}
      {saved ? (
        <p className="m-0 text-[13px] text-ash" role="status">
          {saved}
        </p>
      ) : null}
      <Button type="submit" className="self-start">
        Add reading
      </Button>
    </form>
  );
}

function Readings({ s, today }: { s: TrackerSummary; today: string }) {
  const [all, setAll] = useState(false);
  const newest = [...s.readings].reverse();
  const shown = all ? newest : newest.slice(0, FIRST_READINGS);
  const editable = !s.tracker.source;
  return (
    <section className="tile flex flex-col gap-2 p-4 lg:p-5" aria-label="Readings" data-testid="readings">
      <TileTitle note={newest.length ? `${newest.length}` : undefined}>Readings</TileTitle>
      {newest.length ? (
        <ul className="m-0 flex list-none flex-col p-0">
          {shown.map((r, i) => (
            <ReadingRow key={r.id ?? `${r.date}-${i}`} r={r} tracker={s.tracker} today={today} editable={editable} />
          ))}
        </ul>
      ) : (
        <p className="m-0 text-ash">{editable ? 'Add the first reading above, or tell Claude.' : 'Nothing logged yet. Tell Claude the number today.'}</p>
      )}
      {!all && newest.length > shown.length ? (
        <Button variant="text" className="self-start" onClick={() => setAll(true)}>
          Show all {newest.length}
        </Button>
      ) : null}
    </section>
  );
}

function ReadingRow({ r, tracker, today, editable }: { r: TrackerReading; tracker: Tracker; today: string; editable: boolean }) {
  const [mode, setMode] = useState<'view' | 'edit' | 'delete'>('view');
  const [value, setValue] = useState(String(r.value));
  const [date, setDate] = useState(r.date);
  const [note, setNote] = useState(r.note ?? '');
  const [error, setError] = useState('');

  async function save(e: FormEvent) {
    e.preventDefault();
    const c = checkReading(value, date, today);
    if (typeof c === 'string') return setError(c);
    if (r.id) await trackerRepo.updateEntry(r.id, { value: c.value, date: c.date, note: note.trim().slice(0, TRACKER_NOTE_CHARS) || undefined });
    setError('');
    setMode('view');
  }

  if (mode === 'edit') {
    return (
      <li className="border-t border-line py-3 first:border-t-0">
        <form className="flex flex-col gap-3" onSubmit={(e) => void save(e)} aria-label={`Edit the reading of ${dayName(r.date)}`}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_1fr_2fr]">
            <Field label="Value">
              <TextInput inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
            </Field>
            <Field label="Day">
              <TextInput type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <div className="col-span-2 sm:col-span-1">
              <Field label="Note">
                <TextInput value={note} maxLength={TRACKER_NOTE_CHARS} onChange={(e) => setNote(e.target.value)} />
              </Field>
            </div>
          </div>
          {error ? <p className="m-0 text-[13px] text-bad">{error}</p> : null}
          <div className="flex flex-wrap gap-3">
            <Button variant="outline" type="submit">
              Save
            </Button>
            <Button variant="text" type="button" onClick={() => setMode('view')}>
              Cancel
            </Button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 border-t border-line py-2 first:border-t-0" data-testid="reading">
      <span className="flex min-w-0 flex-1 flex-col">
        <span>{withUnit(fmtNum(r.value), tracker.unit)}</span>
        <span className="text-[13px] text-ash">
          {dayName(r.date)}
          {r.note ? `, ${r.note}` : ''}
        </span>
      </span>
      {editable && mode === 'view' ? (
        <span className="flex gap-4">
          <Button variant="text" className="min-h-11" onClick={() => setMode('edit')} aria-label={`Edit ${fmtNum(r.value)} on ${dayName(r.date)}`}>
            Edit
          </Button>
          <Button variant="text" className="min-h-11" onClick={() => setMode('delete')} aria-label={`Delete ${fmtNum(r.value)} on ${dayName(r.date)}`}>
            Delete
          </Button>
        </span>
      ) : null}
      {editable && mode === 'delete' ? (
        <span className="flex gap-3">
          <Button variant="outline" onClick={() => r.id && void trackerRepo.removeEntry(r.id)}>
            Delete for good
          </Button>
          <Button variant="text" className="min-h-11" onClick={() => setMode('view')}>
            Keep
          </Button>
        </span>
      ) : null}
    </li>
  );
}

