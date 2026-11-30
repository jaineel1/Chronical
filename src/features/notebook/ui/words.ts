import { writtenAtOf } from '@/data/pageRepo';
import type { Page } from '@/data/types';
import { areaById, isAreaId } from '@/lib/game/areas';
import { agoLabel } from '../format';

/** "Claude, 3 days ago" or "You, today". */
export function writtenBy(p: Page, today: string, rollover?: number): string {
  return `${p.by === 'you' ? 'You' : 'Claude'}, ${agoLabel(writtenAtOf(p), today, rollover).replace(/^on /, '')}`;
}

export function areaLabel(p: Page): string | undefined {
  return p.area && isAreaId(p.area) ? areaById(p.area).label : undefined;
}
