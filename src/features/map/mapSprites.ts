/** Pixel maps for the Map: the routine shield and the goal flag. 'o' is the outline, 'x' the fill. */
import { EMBER_ART } from '@/ui/sprites';

export const SHIELD_MAP = [
  'ooooooo',
  'oxxxxxo',
  'oxxxxxo',
  'oxxxxxo',
  'oxxxxxo',
  '.oxxxo.',
  '..oxo..',
  '...o...',
] as const;

export type ShieldLook = { used: boolean; atRisk: boolean };

/** Chalk while the week's shield is unused, line grey once spent; the outline turns red when the streak is at risk. */
export function shieldPalette({ used, atRisk }: ShieldLook): Readonly<Record<'o' | 'x', string>> {
  const fill = used ? EMBER_ART.line : EMBER_ART.chalk;
  return { o: atRisk ? '#ff7066' : fill, x: fill };
}

export const FLAG_MAP = ['xxxx.', 'xxxx.', 'xxx..', 'x....', 'x....', 'x....', 'x....'] as const;
