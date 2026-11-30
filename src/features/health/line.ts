/**
 * The Health line: one line of text an iPhone Shortcut builds from today's Apple Health samples.
 *
 *   health 2026-11-30 steps=11352 sleep=6.5 weight=72.4 active=520 resting=58 workout=62 distance=7.2
 *
 * Keys optional, any order, unknown keys ignored, the date optional (absent: today's game day; more
 * than 7 days back or ahead of today is refused). Units are fixed (see `HEALTH_KEYS`). Every value
 * arrives unchecked: an absurd one is refused and the rest are kept. Pure.
 */
import { addDays, daysBetween } from '@/lib/dates';

/** The longest line read; the rest is cut. */
export const HEALTH_LINE_CHARS = 300;
/** How many days back a line may be for. */
export const HEALTH_DAYS_BACK = 7;

export type HealthKey = 'steps' | 'sleep' | 'weight' | 'active' | 'resting' | 'workout' | 'distance';

/** Keys whose Shortcut buckets add up to the day's total. */
const SUMMED = new Set<HealthKey>(['steps', 'sleep', 'active', 'workout', 'distance']);

/** Day-log numbers a Health value goes into. */
export type HealthLogField = 'steps' | 'sleepHours' | 'weightKg' | 'workoutMin';

export interface HealthKeyInfo {
  key: HealthKey;
  /** What the screen and the prompt call it. */
  label: string;
  unit: string;
  min: number;
  max: number;
  /** Decimals kept. */
  places: number;
  /** Unit words that may follow the number ("72.4kg"). */
  suffixes: string[];
  /** The day-log field it goes into, or the tracker it is a reading on. */
  log?: HealthLogField;
  tracker?: string;
}

export const HEALTH_KEYS: readonly HealthKeyInfo[] = [
  { key: 'steps', label: 'Steps', unit: 'steps', min: 0, max: 100_000, places: 0, suffixes: ['steps'], log: 'steps' },
  { key: 'sleep', label: 'Sleep', unit: 'h', min: 0, max: 24, places: 2, suffixes: ['h', 'hr', 'hrs', 'hours'], log: 'sleepHours' },
  { key: 'weight', label: 'Weight', unit: 'kg', min: 20, max: 300, places: 1, suffixes: ['kg'], log: 'weightKg' },
  { key: 'active', label: 'Active energy', unit: 'kcal', min: 0, max: 10_000, places: 0, suffixes: ['kcal', 'cal'], tracker: 'Active energy' },
  { key: 'resting', label: 'Resting heart rate', unit: 'bpm', min: 25, max: 220, places: 0, suffixes: ['bpm'], tracker: 'Resting heart rate' },
  { key: 'workout', label: 'Workout', unit: 'min', min: 0, max: 1440, places: 0, suffixes: ['min', 'mins'], log: 'workoutMin' },
  { key: 'distance', label: 'Distance', unit: 'km', min: 0, max: 200, places: 2, suffixes: ['km'], tracker: 'Distance' },
];

/** The line with every key, for the Shortcut's Text action. */
export const HEALTH_TEMPLATE = 'health steps=[Steps] sleep=[Sleep hours] weight=[Weight] active=[Active energy] resting=[Resting heart rate] workout=[Workout minutes] distance=[Distance]';

/** Other words the Shortcut may write for a key. */
const ALIASES: Record<string, HealthKey> = {
  step: 'steps',
  sleephours: 'sleep',
  weightkg: 'weight',
  kg: 'weight',
  activeenergy: 'active',
  kcal: 'active',
  energy: 'active',
  rhr: 'resting',
  restinghr: 'resting',
  restingheartrate: 'resting',
  workouts: 'workout',
  workoutmin: 'workout',
  exercise: 'workout',
  km: 'distance',
};

export function healthKeyInfo(key: HealthKey): HealthKeyInfo {
  return HEALTH_KEYS.find((k) => k.key === key)!;
}

function keyOf(word: string): HealthKey | undefined {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (HEALTH_KEYS.some((k) => k.key === w)) return w as HealthKey;
  return ALIASES[w];
}

/**
 * A number as Shortcuts may write it: "11352", "11,352", "1,02,000" (thousands), "72,4" (a decimal comma),
 * "6:30" (hours and minutes, sleep only), with an optional unit word after it. Null when it is not one.
 */
export function healthNumber(raw: string, info: HealthKeyInfo): number | null {
  let s = raw.trim().toLowerCase();
  const unit = s.match(/[a-z]+$/)?.[0];
  if (unit) {
    if (!info.suffixes.includes(unit)) return null;
    s = s.slice(0, -unit.length).trim();
  }
  if (info.key === 'sleep') {
    const hm = s.match(/^(\d{1,2}):([0-5]\d)$/);
    if (hm) return Number(hm[1]) + Number(hm[2]) / 60;
  }
  if (/^\d{1,3}(,\d{2,3})*,\d{3}(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(s) && !/^-?\.\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function rounded(n: number, places: number): number {
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

export interface ParsedHealthLine {
  /** The day the numbers are for. Undefined when the date was refused. */
  date?: string;
  /** True when the line named its date. */
  dated: boolean;
  values: Partial<Record<HealthKey, number>>;
  /** What was refused and why, one plain line each. */
  refused: string[];
  /** Keys not known here, left alone. */
  ignored: string[];
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function validDay(key: string): boolean {
  if (!DAY_RE.test(key)) return false;
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

/**
 * Reads a Health line, or returns null when the text is not one: it must start with the word "health"
 * and every word after it must be a date or a key=value pair, so a sentence that happens to start with
 * "health" ("health is fine today") stays a sentence.
 */
export function parseHealthLine(text: string, today: string): ParsedHealthLine | null {
  if (typeof text !== 'string') return null;
  let line = (text.split(/\r?\n/).find((l) => l.trim()) ?? '').trim();
  // Cut at a space so no pair is broken in half.
  if (line.length > HEALTH_LINE_CHARS) line = line.slice(0, line.lastIndexOf(' ', HEALTH_LINE_CHARS) + 1 || HEALTH_LINE_CHARS).trim();
  const m = line.match(/^health\b:?\s*(.*)$/i);
  if (!m) return null;
  const words = (m[1] ?? '').split(/[\s;]+/).filter(Boolean);
  if (!words.length) return null;

  const pairs: [string, string][] = [];
  let dateWord: string | undefined;
  for (const w of words) {
    const lower = w.toLowerCase().replace(/,$/, '');
    if (!w.includes('=')) {
      // A Shortcut list ("4084 / 0", "4084, 0") spills its other items after the first pair's value.
      const last = pairs[pairs.length - 1];
      if (last && (w === '/' || w === ',' || /^-?\d+(\.\d+)?,?$/.test(w))) {
        if (w !== '/' && w !== ',') last[1] = `${last[1]}|${w.replace(/,$/, '')}`;
        continue;
      }
      if (dateWord === undefined && (DAY_RE.test(lower) || lower === 'today' || lower === 'yesterday')) {
        dateWord = lower;
        continue;
      }
      return null;
    }
    const at = w.indexOf('=');
    const k = w.slice(0, at);
    if (!k) return null;
    pairs.push([k, w.slice(at + 1).replace(/,$/, '')]);
  }
  if (!pairs.length) return null;

  const out: ParsedHealthLine = { dated: dateWord !== undefined, values: {}, refused: [], ignored: [] };

  let date = today;
  if (dateWord === 'yesterday') date = addDays(today, -1);
  else if (dateWord && dateWord !== 'today') date = dateWord;
  if (!validDay(date)) out.refused.push(`date ${dateWord}: not a real day, nothing kept`);
  else {
    const ago = daysBetween(date, today);
    if (ago < 0) out.refused.push(`date ${date}: ahead of today, nothing kept`);
    else if (ago > HEALTH_DAYS_BACK) out.refused.push(`date ${date}: more than ${HEALTH_DAYS_BACK} days back, nothing kept`);
    else out.date = date;
  }

  for (const [k, v] of pairs) {
    const key = keyOf(k);
    if (!key) {
      if (!out.ignored.includes(k)) out.ignored.push(k);
      continue;
    }
    const info = healthKeyInfo(key);
    if (!v.trim()) {
      // A Shortcut variable with no sample that day comes out empty: nothing to keep, nothing wrong.
      continue;
    }
    const items = v.split('|').filter((x) => x.trim());
    const nums = items.map((x) => healthNumber(x, info));
    // Several buckets of one day: totals add up, a reading (weight, resting heart rate) keeps the first.
    const n = nums.some((x) => x === null) ? null : SUMMED.has(key) ? nums.reduce<number>((a, b) => a + (b ?? 0), 0) : (nums[0] ?? null);
    if (n === null) {
      out.refused.push(`${key}=${v.slice(0, 20)}: not a number`);
      continue;
    }
    if (n < info.min || n > info.max) {
      out.refused.push(`${key}=${v.slice(0, 20)}: outside ${info.min} to ${info.max} ${info.unit}`);
      continue;
    }
    out.values[key] = rounded(n, info.places);
  }
  if (!out.date) out.values = {};
  return out;
}

/** "steps 11,352", "sleep 6.5 h", "weight 72.4 kg". */
export function healthValueText(key: HealthKey, value: number): string {
  const info = healthKeyInfo(key);
  const n = key === 'steps' ? value.toLocaleString('en-US') : String(value);
  return key === 'steps' ? `steps ${n}` : `${info.label.toLowerCase()} ${n} ${info.unit}`;
}
