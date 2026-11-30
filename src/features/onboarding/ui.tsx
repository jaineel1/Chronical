/**
 * Small controls the wizard and the Vault share. They follow the shared primitives (slate-2 fields,
 * hairlines between rows) and live here so the shared primitives file stays small.
 */
import { useEffect, useState, type ReactNode, type SelectHTMLAttributes } from 'react';
import { Check, PillarDot } from '@/ui/primitives';
import type { Pillar } from '@/data/types';
import type { PartId } from './questions';

/**
 * Native select in the field style. `bare` drops the field and sizes to the chosen option
 * (where supported), so it can sit inside a line of text: "Work ⌄ · by 30 Nov 2026".
 */
export function Select({ className = '', bare = false, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { bare?: boolean }) {
  const look = bare
    ? 'rounded-chip border-0 bg-slate-2 px-1.5 py-0.5 [field-sizing:content]'
    : 'field min-h-11 rounded-inner border-0 bg-slate-2 px-3.5 py-2 text-chalk outline-none';
  return (
    <select className={`cursor-pointer ${look} ${className}`} {...rest}>
      {children}
    </select>
  );
}

/**
 * Checkbox with a label and an optional muted note under it. Optimistic: the box follows the tap
 * at once and re-syncs when the stored value arrives, so it never flickers back mid-write.
 */
export function CheckRow({
  checked,
  onChange,
  label,
  note,
  testId,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void | Promise<unknown>;
  label: ReactNode;
  note?: ReactNode;
  testId?: string;
}) {
  const [local, setLocal] = useState(checked);
  useEffect(() => setLocal(checked), [checked]);
  return (
    <label className="flex cursor-pointer items-start gap-3">
      {/* Check owns its className, so the alignment nudge sits on a wrapper. */}
      <span className="flex">
        <Check
          checked={local}
          onChange={(e) => {
            setLocal(e.target.checked);
            void onChange(e.target.checked);
          }}
          data-testid={testId}
        />
      </span>
      <span className="flex flex-col gap-0.5">
        <span>{label}</span>
        {note ? <span className="text-[13px] text-ash">{note}</span> : null}
      </span>
    </label>
  );
}

/** A thin round progress line. */
export function ProgressLine({ value, label }: { value: number; label: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="bar-track h-1 w-full overflow-hidden rounded-full">
      <div className="h-1 rounded-full bg-current" style={{ width: `${pct}%` }} />
    </div>
  );
}

/** The five pillar parts carry their pillar's dot; the other parts a quiet ring. */
const PART_PILLAR: Partial<Record<PartId, Pillar>> = { body: 'BODY', skin: 'SKIN', mind: 'MIND', dopamine: 'DOPAMINE', work: 'WORK' };

export function PartIcon({ part }: { part: PartId }) {
  const pillar = PART_PILLAR[part];
  return pillar ? <PillarDot pillar={pillar} className="h-2.5 w-2.5" /> : <span aria-hidden="true" className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border-[1.5px] border-ash" />;
}

/** Row link used by the Vault index and lists: title, muted line, chevron. */
export function RowTitle({ title, sub, right }: { title: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate">{title}</span>
        {right}
      </span>
      {sub ? <span className="text-ash">{sub}</span> : null}
    </span>
  );
}
