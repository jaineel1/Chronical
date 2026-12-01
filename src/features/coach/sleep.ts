/**
 * Bed and wake times (pure). A game day's `bedAt` and `wakeAt` are the night that ENDED on that day's
 * morning, as 'HH:MM'. Sleep hours follow from them across midnight; bed times average around midnight.
 */

/** Minutes since midnight of 'HH:MM', or undefined. */
export function clockMin(hhmm: string | undefined): number | undefined {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm ?? '');
  if (!m) return undefined;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : undefined;
}

export function clockText(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/**
 * A clock time as he says it: "23:30", "1am", "1:15 am", "7", "7.30", "midnight". For a bed time a bare
 * hour from 5 to 11 means the evening ("11" is 23:00) and 12 means midnight; for a wake time a bare hour
 * is the morning ("7" is 07:00). Undefined when it is not a time.
 */
export function parseClock(text: unknown, kind: 'bed' | 'wake'): string | undefined {
  if (typeof text !== 'string' && typeof text !== 'number') return undefined;
  const s = String(text).trim().toLowerCase().replace(/\s+/g, ' ');
  if (s === 'midnight') return '00:00';
  if (s === 'noon' || s === 'midday') return '12:00';
  const m = /^(\d{1,2})(?:[:.h](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|a|p)?$/.exec(s);
  if (!m) return undefined;
  let h = Number(m[1]);
  const min = m[2] === undefined ? 0 : Number(m[2]);
  if (min > 59) return undefined;
  const half = m[3]?.[0];
  if (half) {
    if (h < 1 || h > 12) return undefined;
    if (half === 'a') h = h === 12 ? 0 : h;
    else h = h === 12 ? 12 : h + 12;
  } else if (m[2] === undefined) {
    // A bare hour: read it the way a person means it for that end of the night.
    if (h > 23) return undefined;
    if (kind === 'bed' && h >= 5 && h <= 11) h += 12;
    else if (kind === 'bed' && h === 12) h = 0;
  } else if (h > 23) return undefined;
  return clockText(h * 60 + min);
}

/** Hours from bed to wake, across midnight, to two places. Undefined when either is missing. */
export function sleepHoursFrom(bed: string | undefined, wake: string | undefined): number | undefined {
  const b = clockMin(bed);
  const w = clockMin(wake);
  if (b === undefined || w === undefined) return undefined;
  const mins = (w - b + 1440) % 1440;
  return Math.round((mins / 60) * 100) / 100;
}

/** The night lengths that are filled in from times; outside this the times are kept and the hours left alone. */
export const SLEEP_FILL_MIN_H = 1;
export const SLEEP_FILL_MAX_H = 16;

/**
 * The sleep hours to store after the times change, or undefined to leave the stored number alone. Fills
 * only when no number is stored or the stored one came from the old times (so a number he typed, or one
 * Health wrote, is never replaced).
 */
export function sleepFill(stored: number | undefined, before: { bed?: string; wake?: string }, after: { bed?: string; wake?: string }): number | undefined {
  const next = sleepHoursFrom(after.bed, after.wake);
  if (next === undefined || next < SLEEP_FILL_MIN_H || next > SLEEP_FILL_MAX_H) return undefined;
  const old = sleepHoursFrom(before.bed, before.wake);
  if (stored !== undefined && stored !== old) return undefined;
  return next === stored ? undefined : next;
}

/**
 * The average of clock times that sit around midnight (bed times): each is read on a clock that starts at
 * `pivot` ('12:00': noon to noon), so 23:30 and 00:30 average to 00:00, not 12:00. Undefined for none.
 */
export function averageClock(times: readonly string[], pivot = '12:00'): string | undefined {
  const p = clockMin(pivot) ?? 720;
  const mins = times.map(clockMin).filter((m): m is number => m !== undefined);
  if (!mins.length) return undefined;
  const shifted = mins.map((m) => (m - p + 1440) % 1440);
  const mean = shifted.reduce((a, b) => a + b, 0) / shifted.length;
  return clockText(mean + p);
}

/** "23:40 to 07:10". */
export function nightText(bed: string | undefined, wake: string | undefined): string | undefined {
  if (bed && wake) return `${bed} to ${wake}`;
  if (bed) return `bed ${bed}`;
  if (wake) return `up ${wake}`;
  return undefined;
}
