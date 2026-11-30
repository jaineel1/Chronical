/**
 * Claude's orb: what each mood means, and when the orb pops up. Pure, so the moods can be tested
 * without a browser; `Orb.tsx` draws them with CSS.
 */

export type OrbMood = 'idle' | 'armed' | 'listening' | 'thinking' | 'speaking';

export const ORB_MOODS: readonly OrbMood[] = ['idle', 'armed', 'listening', 'thinking', 'speaking'];

/** The orb's sizes in px: in the talk pill, in the dock, and on the stage (phone, desktop column). */
export const ORB_PX = {
  pill: 28,
  dock: 36,
  compact: 44,
  stage: 140,
  stageDesktop: 120,
} as const;

/** Something is happening: the stage shows the orb large. */
export function isActive(mood: OrbMood): boolean {
  return mood === 'listening' || mood === 'thinking' || mood === 'speaking';
}

/**
 * The orb pops up (scales from 0.6 with a soft overshoot) when the microphone opens or an answer
 * starts: whenever it goes from resting to active. Moving between two active moods does not pop.
 */
export function shouldPop(prev: OrbMood | undefined, next: OrbMood): boolean {
  return isActive(next) && (prev === undefined || !isActive(prev));
}

/** Words for screen readers and the title of the orb. */
export const ORB_LABEL: Record<OrbMood, string> = {
  idle: 'Claude is ready',
  armed: 'Claude is waiting for "Hey Claude"',
  listening: 'Claude is listening',
  thinking: 'Claude is thinking',
  speaking: 'Claude is speaking',
};

/** "14 s", "1 min 05 s": how long Claude has been at it. */
export function formatElapsed(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return `${m} min ${String(s % 60).padStart(2, '0')} s`;
}
