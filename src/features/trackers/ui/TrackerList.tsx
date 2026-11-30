import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { TRACKER_NAME_CHARS, TRACKER_UNIT_CHARS, trackerRepo } from '@/data/trackerRepo';
import { TileTitle, plural } from '@/features/console/bits';
import { Button, Check, FIELD_CLASS, Field, TextInput } from '@/ui/primitives';
import { builtinFor } from '../lib/load';
import { useToday, useTrackerSummaries } from '../queries';
import { Sparkline } from './Sparkline';
import { TONE_CLASS, cellFacts } from './facts';

/** Every tracker with its line, last value and trend; "Add a tracker" is the screen's one primary action. */
export function TrackerList() {
  const today = useToday();
  const all = useTrackerSummaries(today, { recentOnly: true });
  const archived = useTrackerSummaries(today, { archived: true, recentOnly: true });
  const [adding, setAdding] = useState(false);
  useShellBar('Trackers', all?.length ? plural(all.length, 'tracker') : undefined);
  if (!all) return <Page>{null}</Page>;

  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 max-w-[60ch] text-[13px] text-ash">Any number worth following. Tell Claude a reading, or add one here.</p>
        {!adding ? (
          <Button onClick={() => setAdding(true)} data-testid="add-tracker">
            Add a tracker
          </Button>
        ) : null}
      </div>
      {adding ? <AddTracker onDone={() => setAdding(false)} /> : null}

      {all.length ? (
        <section className="tile flex flex-col p-4 lg:p-5" aria-label="Every tracker" data-testid="tracker-list">
          <ul className="m-0 flex list-none flex-col p-0">
            {all.map((s) => {
              const f = cellFacts(s, today);
              return (
                <li key={s.tracker.id} className="border-t border-line first:border-t-0">
                  <Link to={`/trackers/${s.tracker.id}`} className="flex min-h-14 items-center gap-3 py-3 text-chalk no-underline" data-testid="tracker-row">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate">{s.tracker.name}</span>
                      <span className="text-[13px] text-ash">
                        {f.figure}
                        {f.unit ? ` ${f.unit}` : ''}
                        {f.figureNote ? ` ${f.figureNote}` : ''}
                        {f.change ? <span className={TONE_CLASS[f.tone]}>{`, ${f.change}`}</span> : null}
                      </span>
                      {f.pace ? <span className="text-[13px] text-ash">{f.pace}</span> : null}
                    </span>
                    <Sparkline values={f.spark} target={s.tracker.sum ? undefined : s.tracker.target} width={96} height={28} className="shrink-0 text-chalk" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : !adding ? (
        <p className="m-0 text-ash" data-testid="trackers-empty">
          No trackers yet. Tell Claude a number worth following (a lift, a run time, money earned), or add one here.
        </p>
      ) : null}

      {archived?.length ? (
        <section className="tile flex flex-col gap-2 p-4 lg:p-5" aria-label="Archived trackers">
          <TileTitle note={plural(archived.length, 'tracker')}>Archived</TileTitle>
          <ul className="m-0 flex list-none flex-col p-0">
            {archived.map((s) => (
              <li key={s.tracker.id} className="flex min-h-12 items-center justify-between gap-3 border-t border-line py-2 first:border-t-0">
                <Link to={`/trackers/${s.tracker.id}`} className="link min-w-0 truncate">
                  {s.tracker.name}
                </Link>
                <Button variant="outline" onClick={() => void trackerRepo.restore(s.tracker.id)}>
                  Bring back
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </Page>
  );
}

function AddTracker({ onDone }: { onDone(): void }) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('');
  const [better, setBetter] = useState<'' | 'up' | 'down'>('');
  const [sum, setSum] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return setError('Give it a name, like "Bench press" or "Agency income".');
    const b = builtinFor(n);
    if (b) {
      const { tracker } = await trackerRepo.ensureSource(b.source, { name: b.name, unit: b.unit, better: b.better, area: b.area });
      if (tracker.archivedAt) await trackerRepo.restore(tracker.id);
      onDone();
      navigate(`/trackers/${tracker.id}`);
      return;
    }
    const { tracker } = await trackerRepo.ensure({ name: n, unit: unit || undefined, better: better || undefined });
    if (sum && !tracker.sum) await trackerRepo.update(tracker.id, { sum: true });
    onDone();
    navigate(`/trackers/${tracker.id}`);
  }

  return (
    <form className="tile flex flex-col gap-3 p-4 lg:p-5" onSubmit={(e) => void submit(e)} aria-label="Add a tracker" data-testid="add-tracker-form">
      <TileTitle>Add a tracker</TileTitle>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Name">
          <TextInput value={name} maxLength={TRACKER_NAME_CHARS} onChange={(e) => setName(e.target.value)} placeholder="Bench press" autoFocus />
        </Field>
        <Field label="Unit">
          <TextInput value={unit} maxLength={TRACKER_UNIT_CHARS} onChange={(e) => setUnit(e.target.value)} placeholder="kg" />
        </Field>
        <Field label="Better is">
          <select className={FIELD_CLASS} value={better} onChange={(e) => setBetter(e.target.value as '' | 'up' | 'down')}>
            <option value="">Either way</option>
            <option value="up">Higher</option>
            <option value="down">Lower</option>
          </select>
        </Field>
        <label className="flex min-h-11 items-center gap-3 self-end">
          <Check checked={sum} onChange={(e) => setSum(e.target.checked)} />
          <span>Readings add up (money, hours)</span>
        </label>
      </div>
      {error ? <p className="m-0 text-[13px] text-bad">{error}</p> : null}
      <div className="flex flex-wrap gap-3">
        <Button variant="outline" type="submit">
          Create
        </Button>
        <Button variant="text" type="button" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
