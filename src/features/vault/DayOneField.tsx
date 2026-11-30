import { useProfile } from '@/data/hooks';
import { profileRepo } from '@/data/repo';
import { DEFAULT_ROLLOVER_HOUR, dayNumber, fromDayKey, todayKey } from '@/lib/dates';
import { Field, TextInput } from '@/ui/primitives';

/** The start of a day key as an ISO time safely inside that game day (noon local). */
export function startIsoFor(dayKey: string): string {
  const d = fromDayKey(dayKey);
  d.setHours(12, 0, 0, 0);
  return d.toISOString();
}

/** Which calendar day counts as Day 1. Days logged before it keep their data. */
export function DayOneField() {
  const profile = useProfile();
  if (!profile?.startedAt) return null;
  const rollover = profile.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const today = todayKey(rollover);
  const start = todayKey(rollover, new Date(profile.startedAt));
  return (
    <Field label="Day 1 was" hint={`Today is Day ${dayNumber(profile.startedAt, rollover)}. Days logged before Day 1 keep their data.`}>
      <TextInput
        type="date"
        value={start}
        max={today}
        onChange={(e) => {
          const v = e.target.value;
          if (/^\d{4}-\d{2}-\d{2}$/.test(v) && v <= today) void profileRepo.update({ startedAt: startIsoFor(v) });
        }}
        className="self-start"
        data-testid="day-one"
      />
    </Field>
  );
}
