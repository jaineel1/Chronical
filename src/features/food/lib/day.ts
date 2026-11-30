/** The numbers of a food day: totals against targets, what is left, what fits, the week. Pure. */
import type { Food, Meal, MealSlot, Nutrition, Settings } from '@/data/types';
import { addDays, daysBetween, formatShortDate, weekdayOf } from '@/lib/dates';
import { sumNutrition } from '@/lib/nutrition';

export type Targets = NonNullable<Settings['targets']>;
export type MeasureKey = 'kcal' | 'proteinG' | 'carbsG' | 'fatG';

export const SLOTS: { slot: MealSlot; label: string }[] = [
  { slot: 'breakfast', label: 'Breakfast' },
  { slot: 'lunch', label: 'Lunch' },
  { slot: 'dinner', label: 'Dinner' },
  { slot: 'snack', label: 'Snacks' },
];

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Fri 28 Nov". */
export function dayName(key: string): string {
  return `${WEEKDAY[weekdayOf(key)] ?? ''} ${formatShortDate(key)}`;
}

/** "Today", "Yesterday", or "Fri 28 Nov". */
export function dayLabel(key: string, today: string): string {
  const ago = daysBetween(key, today);
  return ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : dayName(key);
}

/** A whole number with Indian grouping: 1,850; 12,50,000. */
export function whole(n: number): string {
  return Math.round(n).toLocaleString('en-IN');
}

/** At most one decimal: 12, 12.5. */
export function oneDecimal(n: number): string {
  return (Math.round(n * 10) / 10).toLocaleString('en-IN', { maximumFractionDigits: 1 });
}

/** A portion's weight or macro value: calories whole, the rest one decimal at most. */
export function figureOf(key: MeasureKey | 'grams', n: number): string {
  return key === 'kcal' ? whole(n) : oneDecimal(n);
}

export interface Measure {
  key: MeasureKey;
  label: string;
  unit: string;
  eaten: number;
  target?: number;
  /** target - eaten; negative when past the target. Undefined with no target. */
  left?: number;
  /** eaten / target clamped to 0..1 for a bar; 0 with no target. */
  fill: number;
}

const SPEC: { key: MeasureKey; label: string; unit: string }[] = [
  { key: 'kcal', label: 'Calories', unit: 'kcal' },
  { key: 'proteinG', label: 'Protein', unit: 'g' },
  { key: 'carbsG', label: 'Carbs', unit: 'g' },
  { key: 'fatG', label: 'Fat', unit: 'g' },
];

export function targetOf(targets: Targets | undefined, key: MeasureKey): number | undefined {
  const t = targets?.[key];
  return typeof t === 'number' && t > 0 ? t : undefined;
}

export function measures(total: Nutrition, targets: Targets | undefined): Measure[] {
  return SPEC.map((s) => {
    const eaten = total[s.key] ?? 0;
    const target = targetOf(targets, s.key);
    return { ...s, eaten, target, left: target === undefined ? undefined : target - eaten, fill: target ? Math.max(0, Math.min(1, eaten / target)) : 0 };
  });
}

/** "320 kcal left", "150 kcal over", "target reached" (protein past its target is not a fault). */
export function leftText(m: Measure): string {
  if (m.left === undefined) return '';
  const unit = m.unit === 'kcal' ? ' kcal' : ' g';
  const n = figureOf(m.key, Math.abs(m.left));
  if (m.left >= 0) return `${n}${unit} left`;
  return m.key === 'proteinG' ? `target reached, ${n}${unit} past` : `${n}${unit} over`;
}

export interface DayTotals {
  total: Nutrition;
  portions: number;
  /** Portions with a calorie figure. */
  counted: number;
}

export function dayTotals(meals: { nutrition?: Nutrition }[]): DayTotals {
  const { total, counted } = sumNutrition(meals.map((m) => m.nutrition));
  return { total, portions: meals.length, counted };
}

/** "2 portions have no calories yet", or '' when every portion has them. */
export function missingText(t: DayTotals): string {
  const n = t.portions - t.counted;
  if (n <= 0) return '';
  return n === 1 ? '1 portion has no calories yet.' : `${n} portions have no calories yet.`;
}

/**
 * Up to `max` of his saved foods whose usual portion fits in `kcalLeft`, the most protein per
 * calorie first. Foods with no calorie or protein figure are skipped: they cannot be judged.
 */
export function fitting(foods: Food[], kcalLeft: number, max = 3): Food[] {
  if (!(kcalLeft > 0)) return [];
  return foods
    .filter((f) => typeof f.nutrition?.kcal === 'number' && f.nutrition.kcal > 0 && f.nutrition.kcal <= kcalLeft && typeof f.nutrition.proteinG === 'number')
    .sort((a, b) => b.nutrition!.proteinG! / b.nutrition!.kcal! - a.nutrition!.proteinG! / a.nutrition!.kcal! || a.name.localeCompare(b.name))
    .slice(0, max);
}

export interface WeekRow {
  date: string;
  portions: number;
  kcal?: number;
  proteinG?: number;
}

/** The 7 days ending at `end`, oldest first, from that span's meals. */
export function weekRows(meals: Meal[], end: string): WeekRow[] {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(end, i - 6);
    const day = meals.filter((m) => m.date === date);
    const { total, counted } = dayTotals(day);
    return { date, portions: day.length, kcal: counted ? total.kcal : undefined, proteinG: counted ? total.proteinG : undefined };
  });
}

/** Averages over the days that have calories (a day with nothing logged is not a day of eating nothing). */
export function weekAverages(rows: WeekRow[]): { days: number; kcal?: number; proteinG?: number } {
  const logged = rows.filter((r) => r.kcal !== undefined);
  if (!logged.length) return { days: 0 };
  const avg = (pick: (r: WeekRow) => number | undefined) => {
    const v = logged.map(pick).filter((x): x is number => x !== undefined);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : undefined;
  };
  return { days: logged.length, kcal: avg((r) => r.kcal), proteinG: avg((r) => r.proteinG) };
}

/** A reading of a typed number: '' is "not known" (undefined), a number, or null when it is not one. */
export function readNumber(text: string, max = 100_000): number | undefined | null {
  const s = text.trim().replace(/,/g, '.').replace(/\s/g, '');
  if (!s) return undefined;
  if (!/^\d*\.?\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n <= max ? n : null;
}

/** "250 g · 380 kcal · P 12.5 · C 60 · F 8", only what is known. Calories whole, the rest one decimal. */
export function portionFigures(n: Nutrition | undefined): string {
  if (!n) return '';
  const bits: string[] = [];
  if (n.grams !== undefined) bits.push(`${figureOf('grams', n.grams)} g`);
  if (n.kcal !== undefined) bits.push(`${whole(n.kcal)} kcal`);
  if (n.proteinG !== undefined) bits.push(`P ${oneDecimal(n.proteinG)}`);
  if (n.carbsG !== undefined) bits.push(`C ${oneDecimal(n.carbsG)}`);
  if (n.fatG !== undefined) bits.push(`F ${oneDecimal(n.fatG)}`);
  return bits.join(' · ');
}
