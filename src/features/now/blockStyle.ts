import type { BlockKind } from '@/lib/schedule/schedule';

/**
 * Styling per block kind, shared by the day timeline and the timetable grid. Fixed parts are filled
 * slate-2 with a stripe (chalk class, ash lab, line minor); a routine's window is only outlined;
 * Claude's plan is the one bone block.
 */
export const KIND_CLASS: Record<BlockKind, string> = {
  class: 'raised rounded-[8px] border-l-[3px] border-l-chalk bg-slate-2',
  minor: 'raised rounded-[8px] border-l-2 border-l-line bg-slate-2',
  lab: 'raised rounded-[8px] border-l-[3px] border-l-ash bg-slate-2',
  break: 'rounded-[8px] bg-transparent text-ash',
  routine: 'rounded-[8px] border-[1.5px] border-dashed border-ash bg-slate',
  plan: 'rounded-[8px] bg-bone text-bone-ink [&_.text-ash]:text-bone-mute',
  dated: 'raised rounded-[8px] border-[1.5px] border-chalk bg-slate-2',
};

/** A small swatch per kind for the key under the timeline. */
export const KIND_SWATCH: Record<BlockKind, string> = {
  class: 'border-l-[3px] border-l-chalk bg-slate-2',
  minor: 'border-l-2 border-l-line bg-slate-2',
  lab: 'border-l-[3px] border-l-ash bg-slate-2',
  break: 'border border-line',
  routine: 'border-[1.5px] border-dashed border-ash',
  plan: 'bg-bone',
  dated: 'border-[1.5px] border-chalk bg-slate-2',
};

export const KIND_NAME: Record<BlockKind, string> = {
  class: 'Class',
  minor: 'Minor',
  lab: 'Lab',
  break: 'Break',
  routine: 'Routine',
  plan: 'Plan',
  dated: 'Coming up',
};

/** Faint hatching for breaks. */
export const HATCH = { backgroundImage: 'repeating-linear-gradient(135deg, var(--color-line) 0 1px, transparent 1px 6px)' };
