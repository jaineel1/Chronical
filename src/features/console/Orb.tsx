import { useEffect, useRef, useState } from 'react';
import { ORB_LABEL, shouldPop, type OrbMood } from './orbState';
import './console.css';

/**
 * Claude's orb: a round ember body with a glow. It breathes when idle, wears a slowly turning dashed
 * ring while it waits for "Hey Claude", sends ripples out while it listens, has a bright arc orbiting
 * it while it thinks, and pulses while it speaks. It pops up when it goes from resting to active.
 * With reduced motion every mood is a still with its own ring (the base layer stops the animations).
 */
export function Orb({
  mood,
  size,
  label,
  decorative = false,
  className = '',
}: {
  mood: OrbMood;
  size: number;
  label?: string;
  decorative?: boolean;
  className?: string;
}) {
  const prev = useRef<OrbMood | undefined>(undefined);
  const [pop, setPop] = useState(0);
  useEffect(() => {
    if (shouldPop(prev.current, mood)) setPop((n) => n + 1);
    prev.current = mood;
  }, [mood]);

  return (
    <span
      className={`orb ${className}`}
      data-mood={mood}
      style={{ width: size, height: size, ['--orb' as string]: `${size}px` }}
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : (label ?? ORB_LABEL[mood])}
      data-testid="orb"
    >
      <span key={pop} className={`orb-in ${pop ? 'orb-pop' : ''}`}>
        <span className="orb-ring orb-ring-a" />
        <span className="orb-ring orb-ring-b" />
        <span className="orb-ring orb-ring-c" />
        <span className="orb-arc" />
        <span className="orb-body" />
      </span>
    </span>
  );
}
