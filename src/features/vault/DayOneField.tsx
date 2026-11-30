import { useEffect, useState } from 'react';
import { useProfile } from '@/data/hooks';
import { profileRepo } from '@/data/repo';
import { DEFAULT_ROLLOVER_HOUR, addDays, dayNumber, formatLongDate, fromDayKey, todayKey } from '@/lib/dates';
import { Button, Field, TextInput } from '@/ui/primitives';

export const DAY_NUMBER_MAX = 36500;

/** The start of a day key as an ISO time safely inside that game day (noon local). */
export function startIsoFor(dayKey: string): string {
  const d = fromDayKey(dayKey);
  d.setHours(12, 0, 0, 0);
  return d.toISOString();
}

/** Which number today carries. Day 1 moves; days logged before it keep their data. */
export function DayOneField() {
  const profile = useProfile();
  const rollover = profile?.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const current = profile?.startedAt ? dayNumber(profile.startedAt, rollover) : undefined;
  const [draft, setDraft] = useState('');
  useEffect(() => setDraft(current === undefined ? '' : String(current)), [current]);
  if (!profile?.startedAt || current === undefined) return null;
  const today = todayKey(rollover);
  const n = /^\d{1,5}$/.test(draft.trim()) ? Number(draft.trim()) : NaN;
  const ok = Number.isInteger(n) && n >= 1 && n <= DAY_NUMBER_MAX;
  const dayOne = todayKey(rollover, new Date(profile.startedAt));
  const save = () => {
    if (ok && n !== current) void profileRepo.update({ startedAt: startIsoFor(addDays(today, -(n - 1))) });
  };
  return (
    <Field label="Today is day" hint={`Day 1 was ${formatLongDate(dayOne)}. Days logged before Day 1 keep their data.`}>
      <div className="flex items-center gap-2">
        <TextInput
          inputMode="numeric"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save();
          }}
          className="w-24"
          aria-label="Today is day"
          data-testid="day-number"
        />
        <Button variant="outline" onClick={save} disabled={!ok || n === current} data-testid="day-number-set">
          Set
        </Button>
      </div>
    </Field>
  );
}
