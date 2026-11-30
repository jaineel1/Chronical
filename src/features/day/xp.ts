/**
 * XP is a display unit for the player's points, defined once: 100 XP is one point. The header shows the
 * player's progress to the next level in XP, and a routine row shows what ticking it earns.
 */
import { PILLARS, SUBSTATS } from '@/data/types';
import { levelFromPoints, progressToNextLevel } from '@/lib/game/level';

export const XP_PER_POINT = 100;

export interface LevelXp {
  /** The level as the home shows it: the whole number. */
  level: number;
  /** XP earned inside this level, whole. */
  current: number;
  /** XP the level spans, whole. */
  span: number;
  /** current / span, 0..1. */
  share: number;
}

/** The player's level and progress to the next, in whole XP, from the player's points (mean of the five pillars). */
export function levelXp(points: number): LevelXp {
  const p = progressToNextLevel(points);
  const span = Math.max(1, Math.round(p.span * XP_PER_POINT));
  const current = Math.min(span, Math.max(0, Math.floor(p.current * XP_PER_POINT)));
  return { level: Math.floor(levelFromPoints(points)), current, span, share: current / span };
}

/**
 * What a done routine adds to the player's points when the night closes, in XP. A routine's weight is added
 * to one sub-stat in full (`computeRoutineStats`), a pillar is the mean of its four sub-stats and the player
 * is the mean of the five pillars, so the weight reaches the player divided by 4 and by 5.
 * Skipped routines cost separately (half their weight, a pillar loses at most 5 a night); this is the gain.
 */
export function routineXp(weight: number): number {
  const w = Math.max(0, weight);
  return (w * XP_PER_POINT) / (SUBSTATS.BODY.length * PILLARS.length);
}

/** "50", "7.5": whole when whole, else one decimal. */
export function xpText(xp: number): string {
  const r = Math.round(xp * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}
