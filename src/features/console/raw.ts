/**
 * Reading what Claude sent. Tool input arrives unchecked, so every field is coerced through one of
 * these before it is used. Pure, and imports nothing: the tools and every part share it.
 */

export type Raw = Record<string, unknown>;

export function obj(v: unknown): Raw | undefined {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : undefined;
}

export function list(v: unknown): Raw[] {
  return Array.isArray(v) ? v.map(obj).filter((x): x is Raw => !!x) : [];
}

export function str(v: unknown, max = 300): string | undefined {
  if (typeof v !== 'string' && typeof v !== 'number') return undefined;
  const s = String(v).trim().replace(/\s+/g, ' ');
  return s ? s.slice(0, max) : undefined;
}

export function strings(v: unknown, max = 300): string[] {
  return Array.isArray(v) ? v.map((x) => str(x, max)).filter((x): x is string => !!x) : [];
}

export function given(v: unknown): boolean {
  return v !== undefined && v !== null && v !== '';
}

/** true / false, also as "true", "yes", "done", 1 and their opposites; undefined for anything else. */
export function boolOf(v: unknown): boolean | undefined {
  if (typeof v === 'boolean') return v;
  if (v === 1 || v === 0) return v === 1;
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (['true', 'yes', 'done', 'y', '1'].includes(s)) return true;
  if (['false', 'no', 'not done', 'n', '0'].includes(s)) return false;
  return undefined;
}

/** A finite number inside [min, max], or undefined. */
export function ranged(v: unknown, min: number, max: number): number | undefined {
  if (!given(v) || typeof v === 'boolean') return undefined;
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}

export function trim1(n: number): string {
  return String(Math.round(n * 10) / 10);
}

/**
 * Long text with its line breaks kept (a page, a card's answer): trimmed, runs of blank lines
 * squeezed to one, cut at `max`. Undefined for anything that is not text.
 */
export function longStr(v: unknown, max: number): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return s ? s.slice(0, max) : undefined;
}

/**
 * A day key from what Claude wrote: 'today', 'yesterday', 'tomorrow' or YYYY-MM-DD (a real date).
 * Undefined for anything else.
 */
export function dayKeyOf(v: unknown, today: string): string | undefined {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  const shift = (days: number) => {
    const d = new Date(`${today}T12:00:00`);
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  if (s === 'today') return today;
  if (s === 'yesterday') return shift(-1);
  if (s === 'tomorrow') return shift(1);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined;
  const d = new Date(`${s}T12:00:00`);
  return Number.isNaN(d.getTime()) || d.getDate() !== Number(s.slice(8)) ? undefined : s;
}
