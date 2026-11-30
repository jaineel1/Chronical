import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { TRACKER_NAME_CHARS, TRACKER_UNIT_CHARS, trackerKey, trackerRepo } from '@/data/trackerRepo';
import { AREA_IDS, type AreaId, type Tracker } from '@/data/types';
import { TileTitle } from '@/features/console/bits';
import { AREAS } from '@/lib/game/areas';
import { Button, Check, FIELD_CLASS, Field, TextInput } from '@/ui/primitives';
import { valueOf } from '../part';

export type SettingsChanges = Partial<Pick<Tracker, 'name' | 'unit' | 'area' | 'better' | 'target' | 'targetDate' | 'sum' | 'targetFrom'>>;

export interface SettingsForm {
  name: string;
  unit: string;
  better: '' | 'up' | 'down';
  target: string;
  targetDate: string;
  sum: boolean;
  area: '' | AreaId;
}

export function formOf(t: Tracker): SettingsForm {
  return {
    name: t.name,
    unit: t.unit ?? '',
    better: t.better ?? '',
    target: t.target === undefined ? '' : String(t.target),
    targetDate: t.targetDate ?? '',
    sum: !!t.sum,
    area: t.area ?? '',
  };
}

/**
 * The changes a settings form makes, checked: a name nobody else has, a target that is a number,
 * a target date as a day. A string is the reason it cannot be saved. Pure.
 */
export function settingsChanges(t: Tracker, f: SettingsForm, others: readonly Tracker[], today: string): SettingsChanges | string {
  const name = f.name.trim().replace(/\s+/g, ' ').slice(0, TRACKER_NAME_CHARS);
  if (!name) return 'Give it a name.';
  if (others.some((o) => o.id !== t.id && trackerKey(o.name) === trackerKey(name))) return `There is already a tracker called ${name}.`;
  const target = f.target.trim() ? valueOf(f.target) : undefined;
  if (target === null) return `${f.target.trim()} is not a number. Write the target like 80 or 68.5.`;
  if (f.targetDate && !/^\d{4}-\d{2}-\d{2}$/.test(f.targetDate)) return 'Pick the target day.';
  if (f.targetDate && target === undefined) return 'A target date needs a target number.';
  const next: SettingsChanges = {
    name,
    unit: f.unit.trim().slice(0, TRACKER_UNIT_CHARS) || undefined,
    better: f.better || undefined,
    target,
    targetDate: f.targetDate || undefined,
    sum: t.source ? undefined : f.sum || undefined,
    area: f.area && (AREA_IDS as readonly string[]).includes(f.area) ? f.area : undefined,
  };
  const out: SettingsChanges = {};
  for (const k of Object.keys(next) as (keyof SettingsChanges)[]) {
    if (next[k] !== t[k]) (out as Record<string, unknown>)[k] = next[k];
  }
  if ('target' in out) out.targetFrom = out.target === undefined ? undefined : today;
  return out;
}

export function TrackerSettings({ tracker, today }: { tracker: Tracker; today: string }) {
  const navigate = useNavigate();
  const [f, setF] = useState<SettingsForm>(() => formOf(tracker));
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [archiving, setArchiving] = useState(false);
  const set = <K extends keyof SettingsForm>(k: K, v: SettingsForm[K]) => setF((x) => ({ ...x, [k]: v }));

  async function save(e: FormEvent) {
    e.preventDefault();
    const c = settingsChanges(tracker, f, [...(await trackerRepo.list()), ...(await trackerRepo.list({ archived: true }))], today);
    if (typeof c === 'string') {
      setError(c);
      setNote('');
      return;
    }
    if (Object.keys(c).length) await trackerRepo.update(tracker.id, c);
    setError('');
    setNote(Object.keys(c).length ? 'Saved.' : 'Nothing changed.');
  }

  return (
    <form className="tile flex flex-col gap-3 p-4 lg:p-5" onSubmit={(e) => void save(e)} aria-label="Tracker settings" data-testid="tracker-settings">
      <TileTitle>Settings</TileTitle>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Name">
          <TextInput value={f.name} maxLength={TRACKER_NAME_CHARS} onChange={(e) => set('name', e.target.value)} />
        </Field>
        <Field label="Unit">
          <TextInput value={f.unit} maxLength={TRACKER_UNIT_CHARS} onChange={(e) => set('unit', e.target.value)} />
        </Field>
        <Field label="Better is">
          <select className={FIELD_CLASS} value={f.better} onChange={(e) => set('better', e.target.value as SettingsForm['better'])}>
            <option value="">Either way</option>
            <option value="up">Higher</option>
            <option value="down">Lower</option>
          </select>
        </Field>
        <Field label="Life area">
          <select className={FIELD_CLASS} value={f.area} onChange={(e) => set('area', e.target.value as SettingsForm['area'])}>
            <option value="">None</option>
            {AREAS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label={`Target${f.sum ? ' total' : ''}`}>
          <TextInput inputMode="decimal" value={f.target} onChange={(e) => set('target', e.target.value)} placeholder="None" />
        </Field>
        <Field label="Target date">
          <TextInput type="date" value={f.targetDate} onChange={(e) => set('targetDate', e.target.value)} />
        </Field>
        {tracker.source ? null : (
          <label className="flex min-h-11 items-center gap-3">
            <Check checked={f.sum} onChange={(e) => set('sum', e.target.checked)} />
            <span>Readings add up: show totals per week and this month</span>
          </label>
        )}
      </div>
      {error ? <p className="m-0 text-[13px] text-bad">{error}</p> : null}
      {note ? (
        <p className="m-0 text-[13px] text-ash" role="status">
          {note}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" type="submit">
          Save settings
        </Button>
        {tracker.archivedAt ? (
          <Button variant="text" type="button" className="min-h-11" onClick={() => void trackerRepo.restore(tracker.id)}>
            Bring back
          </Button>
        ) : archiving ? (
          <>
            <Button
              variant="outline"
              type="button"
              onClick={() => {
                void trackerRepo.archive(tracker.id).then(() => navigate('/trackers'));
              }}
            >
              Archive, keep the readings
            </Button>
            <Button variant="text" type="button" className="min-h-11" onClick={() => setArchiving(false)}>
              Keep it
            </Button>
          </>
        ) : (
          <Button variant="text" type="button" className="min-h-11" onClick={() => setArchiving(true)}>
            Archive
          </Button>
        )}
      </div>
    </form>
  );
}
