import type { CSSProperties, ReactNode } from 'react';
import '@/theme/anim-rewards.css';
import type { Pillar } from '@/data/types';
import { PILLAR_FILL } from '@/ui/primitives';

/**
 * The same row as `StatRow` (name | 6px round bar | value | trailing), with a bar that can fill from
 * `from` to `value` once. Without `from` it renders exactly like `StatRow`.
 */
export function FillStatRow({
  name,
  value,
  from,
  max = 10,
  trailing,
  nameWidth = 84,
  pillar,
}: {
  name: string;
  value: number;
  /** The value before; the bar steps from here to `value` when it mounts. */
  from?: number;
  max?: number;
  trailing?: ReactNode;
  nameWidth?: number;
  /** Colours the bar with the pillar's colour. */
  pillar?: Pillar;
}) {
  const pct = (v: number) => Math.max(0, Math.min(100, (v / max) * 100));
  const to = `${pct(value)}%`;
  const animate = from !== undefined && from !== value;
  const style: CSSProperties & Record<'--rw-from' | '--rw-to', string> = { width: to, '--rw-from': `${pct(from ?? value)}%`, '--rw-to': to };
  return (
    <div className="flex items-center gap-3">
      <span style={{ width: nameWidth }} className="shrink-0 truncate">
        {name}
      </span>
      <div className="bar-track h-1.5 flex-1 overflow-hidden rounded-full">
        <div className={`h-1.5 rounded-full ${pillar ? PILLAR_FILL[pillar] : 'bg-current'} ${animate ? 'rw-fill' : ''}`} style={style} data-testid={animate ? 'bar-fill' : undefined} />
      </div>
      <span className="w-[32px] shrink-0 text-right tabular-nums">{value.toFixed(1)}</span>
      {trailing}
    </div>
  );
}
