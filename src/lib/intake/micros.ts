/**
 * Micronutrients: which ones are followed, their units, the daily values printed on labels, the upper
 * limits that exist, reading them from a tool call, adding a day up and comparing it. Pure.
 *
 * Reference amounts are the FDA Daily Values for adults (the "% DV" on a label). Upper limits are the
 * tolerable upper intake levels for adults (US National Academies, as listed by the NIH Office of
 * Dietary Supplements). `ulOn: 'supp'` marks a limit that applies to supplements and fortified food
 * only (magnesium, niacin, folic acid, vitamin E), so it is compared with the supplement part alone.
 * Vitamin A has a limit for the preformed kind only, which a label rarely tells apart: none is shown.
 */
import type { MicroId, Micros } from '@/data/types';

export interface MicroSpec {
  id: MicroId;
  label: string;
  unit: 'g' | 'mg' | 'mcg';
  /** Daily value; none for omega-3. */
  dv?: number;
  /** For sodium the daily value is a ceiling, not a goal. */
  ceiling?: boolean;
  ul?: number;
  ulOn?: 'total' | 'supp';
  /** The most one portion or one supplement may carry: a guard against a slipped unit. */
  max: number;
}

export const MICROS: readonly MicroSpec[] = [
  { id: 'fiber', label: 'Fibre', unit: 'g', dv: 28, max: 150 },
  { id: 'sodium', label: 'Sodium', unit: 'mg', dv: 2300, ceiling: true, max: 20000 },
  { id: 'potassium', label: 'Potassium', unit: 'mg', dv: 4700, max: 15000 },
  { id: 'calcium', label: 'Calcium', unit: 'mg', dv: 1300, ul: 2500, ulOn: 'total', max: 5000 },
  { id: 'iron', label: 'Iron', unit: 'mg', dv: 18, ul: 45, ulOn: 'total', max: 200 },
  { id: 'magnesium', label: 'Magnesium', unit: 'mg', dv: 420, ul: 350, ulOn: 'supp', max: 2000 },
  { id: 'zinc', label: 'Zinc', unit: 'mg', dv: 11, ul: 40, ulOn: 'total', max: 200 },
  { id: 'selenium', label: 'Selenium', unit: 'mcg', dv: 55, ul: 400, ulOn: 'total', max: 2000 },
  { id: 'iodine', label: 'Iodine', unit: 'mcg', dv: 150, ul: 1100, ulOn: 'total', max: 5000 },
  { id: 'vita', label: 'Vitamin A', unit: 'mcg', dv: 900, max: 20000 },
  { id: 'vitc', label: 'Vitamin C', unit: 'mg', dv: 90, ul: 2000, ulOn: 'total', max: 10000 },
  { id: 'vitd', label: 'Vitamin D', unit: 'mcg', dv: 20, ul: 100, ulOn: 'total', max: 2000 },
  { id: 'vite', label: 'Vitamin E', unit: 'mg', dv: 15, ul: 1000, ulOn: 'supp', max: 2000 },
  { id: 'vitk', label: 'Vitamin K', unit: 'mcg', dv: 120, max: 5000 },
  { id: 'b1', label: 'Thiamin (B1)', unit: 'mg', dv: 1.2, max: 500 },
  { id: 'b2', label: 'Riboflavin (B2)', unit: 'mg', dv: 1.3, max: 500 },
  { id: 'b3', label: 'Niacin (B3)', unit: 'mg', dv: 16, ul: 35, ulOn: 'supp', max: 2000 },
  { id: 'b6', label: 'Vitamin B6', unit: 'mg', dv: 1.7, ul: 100, ulOn: 'total', max: 500 },
  { id: 'folate', label: 'Folate', unit: 'mcg', dv: 400, ul: 1000, ulOn: 'supp', max: 10000 },
  { id: 'b12', label: 'Vitamin B12', unit: 'mcg', dv: 2.4, max: 10000 },
  { id: 'omega3', label: 'Omega-3 (EPA + DHA)', unit: 'mg', max: 10000 },
];

export const MICRO_IDS = MICROS.map((m) => m.id);
const BY_ID = new Map(MICROS.map((m) => [m.id, m]));

export function microSpec(id: MicroId): MicroSpec {
  return BY_ID.get(id)!;
}

/** The name a tool call uses for a nutrient: its id and unit, "vitd_mcg". The unit in the name is the point. */
export function microKey(spec: MicroSpec): string {
  return `${spec.id}_${spec.unit}`;
}

/** Every tool key in order, for the prompt: "fiber_g, sodium_mg, ...". */
export const MICRO_KEYS = MICROS.map(microKey).join(', ');

/** Other spellings a model reaches for, mapped to an id and a factor into the stored unit. */
const ALIASES: Record<string, [MicroId, number]> = {
  fibre_g: ['fiber', 1],
  vitd_iu: ['vitd', 1 / 40],
  vita_iu: ['vita', 0.3],
  omega3_g: ['omega3', 1000],
  sodium_g: ['sodium', 1000],
  potassium_g: ['potassium', 1000],
  calcium_g: ['calcium', 1000],
  b12_mg: ['b12', 1000],
  folate_mg: ['folate', 1000],
  vitamin_a_mcg: ['vita', 1],
  vitamin_c_mg: ['vitc', 1],
  vitamin_d_mcg: ['vitd', 1],
  vitamin_e_mg: ['vite', 1],
  vitamin_k_mcg: ['vitk', 1],
  thiamin_mg: ['b1', 1],
  riboflavin_mg: ['b2', 1],
  niacin_mg: ['b3', 1],
};

const round = (n: number) => (n >= 100 ? Math.round(n) : n >= 10 ? Math.round(n * 10) / 10 : Math.round(n * 100) / 100);

/**
 * Reads the micros of a tool call: an object of `<id>_<unit>` numbers. A key it does not know or a
 * number out of range is named in `problems` and left out; zero is left out without a word. Returns
 * undefined micros when nothing usable was given.
 */
export function parseMicros(raw: unknown): { micros?: Micros; problems: string[] } {
  const problems: string[] = [];
  if (raw === undefined || raw === null) return { problems };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { problems: [`micros is an object of amounts with these names: ${MICRO_KEYS}. It was not used.`] };
  const out: Micros = {};
  const unknown: string[] = [];
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim().toLowerCase().replace(/[\s-]+/g, '_');
    const spec = MICROS.find((m) => microKey(m) === key || m.id === key);
    const alias = ALIASES[key];
    const id = spec?.id ?? alias?.[0];
    if (!id) {
      unknown.push(k);
      continue;
    }
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
    const s = microSpec(id);
    const amount = n * (spec ? 1 : alias![1]);
    if (!Number.isFinite(amount) || amount < 0 || amount > s.max) {
      problems.push(`${microKey(s)} has to be a number from 0 to ${s.max}; ${String(v).slice(0, 20)} was not used.`);
      continue;
    }
    if (amount > 0) out[id] = round(amount);
  }
  if (unknown.length) problems.push(`micros has no ${unknown.slice(0, 6).join(', ')}: it was left out. The names are ${MICRO_KEYS}.`);
  return { micros: Object.keys(out).length ? out : undefined, problems };
}

export function sumMicros(list: readonly (Micros | undefined)[]): Micros {
  const total: Micros = {};
  for (const m of list) {
    if (!m) continue;
    for (const id of MICRO_IDS) {
      const v = m[id];
      if (typeof v === 'number' && v > 0) total[id] = (total[id] ?? 0) + v;
    }
  }
  return total;
}

/** The same micros for a portion `factor` times the size. */
export function scaleMicros(m: Micros | undefined, factor: number): Micros | undefined {
  if (!m || !Number.isFinite(factor) || factor <= 0) return m;
  const out: Micros = {};
  for (const id of MICRO_IDS) {
    const v = m[id];
    if (typeof v === 'number') out[id] = round(v * factor);
  }
  return Object.keys(out).length ? out : undefined;
}

export interface MicroRow {
  spec: MicroSpec;
  food: number;
  supp: number;
  total: number;
  /** His own target when he set one, else the daily value; undefined for omega-3 with no target. */
  target?: number;
  ownTarget: boolean;
  /** total / target, 0..1 for a bar. */
  fill: number;
  /** Percent of the target, whole; undefined with no target. */
  pct?: number;
  /** Past the upper limit (of the total, or of the supplement part where the limit is on supplements). */
  over: boolean;
}

/** One row per nutrient that has an amount today or a target of his own, in the fixed order. */
export function microRows(food: Micros, supp: Micros, own: Micros | undefined, all = false): MicroRow[] {
  const rows: MicroRow[] = [];
  for (const spec of MICROS) {
    const f = food[spec.id] ?? 0;
    const s = supp[spec.id] ?? 0;
    const mine = own?.[spec.id];
    const ownTarget = typeof mine === 'number' && mine > 0;
    if (!all && f + s <= 0 && !ownTarget) continue;
    const target = ownTarget ? mine : spec.dv;
    const total = f + s;
    const over = spec.ul !== undefined && (spec.ulOn === 'supp' ? s : total) > spec.ul;
    rows.push({ spec, food: f, supp: s, total, target, ownTarget, fill: target ? Math.max(0, Math.min(1, total / target)) : 0, pct: target ? Math.round((total / target) * 100) : undefined, over });
  }
  return rows;
}

/** "12", "1.2", "0.45": as many digits as the size of the number deserves. */
export function microFigure(n: number): string {
  return round(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

/** "Vitamin D 25 mcg", for a list of what something holds. */
export function microList(m: Micros | undefined, max = 30): string {
  if (!m) return '';
  return MICROS.filter((s) => (m[s.id] ?? 0) > 0)
    .slice(0, max)
    .map((s) => `${s.label} ${microFigure(m[s.id]!)} ${s.unit}`)
    .join(', ');
}

/** The sentence for a row past its limit. */
export function overText(r: MicroRow): string {
  const of = r.spec.ulOn === 'supp' ? 'from supplements' : 'in total';
  return `${r.spec.label}: ${microFigure(r.spec.ulOn === 'supp' ? r.supp : r.total)} ${r.spec.unit} ${of}, above the upper limit of ${microFigure(r.spec.ul!)} ${r.spec.unit} a day.`;
}
