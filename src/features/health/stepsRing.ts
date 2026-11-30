export const DEFAULT_STEPS_TARGET = 10000;

export interface StepsRing {
  steps: number;
  target: number;
  /** 0 to 1, for the arc. */
  share: number;
  /** Steps still to go, 0 once the target is met. */
  left: number;
  fromHealth: boolean;
}

/** Today's steps against the target (`settings.targets.steps`, else 10,000). */
export function stepsRing(steps: number | undefined, target: number | undefined, fromHealth: boolean): StepsRing {
  const s = typeof steps === 'number' && Number.isFinite(steps) && steps > 0 ? Math.round(steps) : 0;
  const t = typeof target === 'number' && Number.isFinite(target) && target > 0 ? Math.round(target) : DEFAULT_STEPS_TARGET;
  return { steps: s, target: t, share: Math.min(1, s / t), left: Math.max(0, t - s), fromHealth };
}

export function groupDigits(n: number): string {
  return new Intl.NumberFormat('en-IN').format(n);
}
