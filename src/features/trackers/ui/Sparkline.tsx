/** A small line of a tracker's recent values. Decoration only: the same facts are in text beside it. */
export function Sparkline({ values, target, width = 120, height = 32, className = '' }: { values: readonly number[]; target?: number; width?: number; height?: number; className?: string }) {
  const pad = 3;
  const all = target === undefined ? values : [...values, target];
  const hi = Math.max(...all);
  const lo = Math.min(...all);
  const span = hi - lo || 1;
  const x = (i: number) => pad + (values.length > 1 ? (i / (values.length - 1)) * (width - pad * 2) : (width - pad * 2) / 2);
  const y = (v: number) => height - pad - ((v - lo) / span) * (height - pad * 2);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  return (
    <svg aria-hidden="true" width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={`block max-w-full ${className}`}>
      {target !== undefined && values.length ? (
        <line x1={pad} x2={width - pad} y1={y(target)} y2={y(target)} stroke="var(--color-line)" strokeWidth="1.5" strokeDasharray="3 4" />
      ) : null}
      {values.length > 1 ? (
        <path d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      ) : values.length === 1 ? (
        <circle cx={x(0)} cy={y(values[0]!)} r="2.5" fill="currentColor" />
      ) : (
        <line x1={pad} x2={width - pad} y1={height - pad} y2={height - pad} stroke="var(--color-line)" strokeWidth="2" strokeDasharray="2 4" strokeLinecap="round" />
      )}
    </svg>
  );
}
