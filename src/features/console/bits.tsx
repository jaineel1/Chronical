/** Small pieces the home screen's tiles and the conversation share. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { Pillar } from '@/data/types';
import { SHELF_LABEL, type Shelf } from './commands';
import './console.css';

/** Pillar colours as Tailwind classes. Always next to the pillar's name. */
export const PILLAR_BG: Record<Pillar, string> = {
  BODY: 'bg-body',
  SKIN: 'bg-skin',
  MIND: 'bg-mind',
  WORK: 'bg-work',
  DOPAMINE: 'bg-dopa',
};

/** Where each shelf can be seen. Screen changes have no place of their own. */
export const SHELF_PATH: Record<Shelf, string | undefined> = {
  log: '/campfire',
  memory: '/web',
  people: '/people',
  game: '/you',
  screen: undefined,
  plan: '/now',
  part: undefined,
};

/** What was kept and where: the shelf in ash, the thing in chalk. A link to the shelf where there is one. */
export function KeptChip({ shelf, text, onOpen, label, path }: { shelf: Shelf; text: string; onOpen?: () => void; label?: string; path?: string }) {
  const name = label ?? SHELF_LABEL[shelf];
  const body = (
    <>
      <span className="shrink-0 text-ash-2">{name}</span>
      <span className="min-w-0">{text}</span>
    </>
  );
  const cls = 'cv-in inline-flex max-w-full items-baseline gap-2 rounded-chip bg-slate-2 px-2.5 py-1.5 text-[13px] leading-snug text-chalk no-underline';
  const to = path ?? SHELF_PATH[shelf];
  return to ? (
    <Link to={to} className={cls} onClick={onOpen} title={`Open ${name}`}>
      {body}
    </Link>
  ) : (
    <span className={cls}>{body}</span>
  );
}

/** A value counting to its new figure when it changes (about 400ms). Starts at the value: no count on load. */
export function useCountUp(value: number, ms = 400): number {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    if (start === value) return;
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      from.current = value;
      setShown(value);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      const eased = 1 - Math.pow(1 - k, 3);
      const v = start + (value - start) * eased;
      from.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return shown;
}

/** A figure that counts to its new value. `format` turns the in-between numbers into text. */
export function Count({ value, format }: { value: number; format: (v: number) => string }) {
  const v = useCountUp(value);
  return <>{format(v)}</>;
}

/**
 * True for a moment after `key` changes (not on first render): the tile that changed rings ember once.
 * Returns a class to put on the tile.
 */
export function useRingOnChange(key: string | number | undefined): string {
  const prev = useRef(key);
  const [n, setN] = useState(0);
  useEffect(() => {
    const was = prev.current;
    prev.current = key;
    // Data arriving after the first paint (undefined, then a value) is the load, not a change.
    if (was === undefined || key === undefined || was === key) return;
    setN((x) => x + 1);
    const t = window.setTimeout(() => setN(0), 950);
    return () => window.clearTimeout(t);
  }, [key]);
  return n ? 'hs-ring' : '';
}

/**
 * A 14-day line: one series, 2px, the last value marked with a dot. Days without a value leave a gap.
 * `zoom` fits the range between the lowest and highest value (for weight, which moves by little).
 */
export function Spark({
  values,
  max,
  zoom = false,
  label,
  width = 96,
  height = 28,
  tone = 'chalk',
}: {
  values: readonly (number | undefined)[];
  max?: number;
  zoom?: boolean;
  label: string;
  width?: number;
  height?: number;
  tone?: 'chalk' | 'bone';
}) {
  const known = values.filter((v): v is number => v !== undefined);
  const stroke = tone === 'bone' ? 'var(--color-bone-ink)' : 'var(--color-chalk)';
  const track = tone === 'bone' ? 'rgba(31,32,35,0.14)' : 'var(--color-line)';
  if (known.length === 0) {
    return (
      <svg role="img" aria-label={`${label}: nothing logged yet`} width={width} height={height} className="block shrink-0">
        <line x1="2" x2={width - 2} y1={height - 3} y2={height - 3} stroke={track} strokeWidth="2" strokeDasharray="2 4" strokeLinecap="round" />
      </svg>
    );
  }
  const hi = zoom ? Math.max(...known) : Math.max(max ?? 0, ...known);
  const lo = zoom ? Math.min(...known) : 0;
  const span = hi - lo || 1;
  const pad = 4;
  const x = (i: number) => pad + (i / Math.max(1, values.length - 1)) * (width - pad * 2);
  const y = (v: number) => height - pad - ((v - lo) / span) * (height - pad * 2);
  // Runs of consecutive known days, each its own path, so a missing day is a gap.
  const runs: string[] = [];
  let cur = '';
  values.forEach((v, i) => {
    if (v === undefined) {
      if (cur) runs.push(cur);
      cur = '';
    } else cur += `${cur ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
  });
  if (cur) runs.push(cur);
  const lastIndex = values.length - 1 - [...values].reverse().findIndex((v) => v !== undefined);
  const last = values[lastIndex]!;
  return (
    <svg role="img" aria-label={label} width={width} height={height} className="block shrink-0 overflow-visible">
      <line x1={pad} x2={width - pad} y1={height - pad} y2={height - pad} stroke={track} strokeWidth="1" />
      {runs.map((d, i) =>
        d.includes('L') ? (
          <path key={i} d={d} pathLength={1} className="hs-draw" fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        ) : null,
      )}
      <circle cx={x(lastIndex)} cy={y(last)} r="4" fill={stroke} stroke={tone === 'bone' ? 'var(--color-bone)' : 'var(--color-slate)'} strokeWidth="2" />
    </svg>
  );
}

/** A round bar: 6px for pillars, 4px for sub-stats. Pillar fill when a pillar is given. */
export function RoundBar({
  value,
  max,
  pillar,
  thin = false,
  label,
  tone = 'dark',
}: {
  value: number;
  max: number;
  pillar?: Pillar;
  thin?: boolean;
  label?: string;
  tone?: 'dark' | 'bone' | 'ember';
}) {
  const pct = Math.max(0, Math.min(100, (value / (max || 1)) * 100));
  const track = tone === 'bone' ? 'bg-bone-ink/12' : tone === 'ember' ? 'bg-ember-ink/20' : 'bg-line';
  const fill = pillar ? PILLAR_BG[pillar] : tone === 'bone' ? 'bg-bone-ink' : tone === 'ember' ? 'bg-ember-ink' : 'bg-chalk';
  return (
    <div
      role={label ? 'meter' : undefined}
      aria-label={label}
      aria-valuenow={label ? Math.round(value * 10) / 10 : undefined}
      aria-valuemin={label ? 0 : undefined}
      aria-valuemax={label ? max : undefined}
      className={`${thin ? 'h-1' : 'h-1.5'} w-full overflow-hidden rounded-full ${track}`}
    >
      <div className={`hs-grow h-full rounded-full ${fill}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** A signed delta in good or bad, with the sign: never colour alone. Empty for zero. */
export function Delta({ value, className = '' }: { value: number; className?: string }) {
  if (!value) return <span className={className} />;
  const text = value > 0 ? `+${value}` : `−${Math.abs(value)}`;
  return <span className={`${value < 0 ? 'text-bad' : 'text-good'} ${className}`}>{text}</span>;
}

/** A tile title: 17px display, with an optional muted note on the right. */
export function TileTitle({ children, note, tone = 'dark' }: { children: ReactNode; note?: ReactNode; tone?: 'dark' | 'bone' | 'ember' }) {
  const mute = tone === 'bone' ? 'text-bone-mute' : tone === 'ember' ? 'text-ember-ink/75' : 'text-ash';
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h2 className="m-0 font-display text-[17px] font-semibold leading-tight">{children}</h2>
      {note ? <span className={`min-w-0 truncate text-right text-[13px] ${mute}`}>{note}</span> : null}
    </div>
  );
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
