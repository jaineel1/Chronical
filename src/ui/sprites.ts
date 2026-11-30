/**
 * Sprite maps. '.' = transparent. Letters index the palette passed to <PixelSprite>.
 * Keep every row the same length.
 */

export const PAPER = {
  paper: '#ebe3d4',
  faint: '#cfc3ae',
  mid: '#8a4a52',
  ink: '#3a1219',
  red: '#b8323b',
  walnut: '#6b3f2a',
} as const;

/**
 * The app's logo and icon: a campfire under a night sky. 14×18. r flame, p flame core, w logs,
 * m stars and moon. Drawn for an ink background. scripts/icons.mjs renders the app icons from it.
 */
export const CAMPFIRE_LOGO_MAP = [
  '.m.........mm.',
  '..........m...',
  '......r...m...',
  '......rr...mm.',
  '.....rrr......',
  '.....rrrr..m..',
  '...r.rrprr....',
  '...rrrrpprr...',
  '..rrrrpppprr..',
  '..rrrppppprr..',
  '..rrpppppppr..',
  '...rrpppppr...',
  '....rrrrrr....',
  'ww..........ww',
  '.wwww....wwww.',
  '....wwwwww....',
  '.wwww....wwww.',
  'ww..........ww',
] as const;
export const CAMPFIRE_LOGO_PALETTE = { r: PAPER.red, p: PAPER.paper, w: PAPER.walnut, m: PAPER.mid } as const;

/** The player. 12×20. h hair, s skin, e eyes, t tunic, p trousers, b boots. */
export const HERO_MAP = [
  '....hhhh....',
  '...hhhhhh...',
  '..hhhhhhhh..',
  '..hssssssh..',
  '..hsessesh..',
  '..hssssssh..',
  '...ssssss...',
  '....ssss....',
  '...tttttt...',
  '..tttttttt..',
  '.stttttttts.',
  '.stttttttts.',
  '.stttttttts.',
  '..tttttttt..',
  '..pppppppp..',
  '..ppp..ppp..',
  '..ppp..ppp..',
  '..ppp..ppp..',
  '..ppp..ppp..',
  '.bbbb..bbbb.',
] as const;

export const HERO_PALETTE = {
  h: PAPER.ink,
  s: PAPER.mid,
  e: PAPER.ink,
  t: PAPER.red,
  p: PAPER.faint,
  b: PAPER.ink,
} as const;

/** 7×7 sun. */
export const SUN_MAP = ['..xxx..', '.xxxxx.', 'xxxxxxx', 'xxxxxxx', 'xxxxxxx', '.xxxxx.', '..xxx..'] as const;
export const SUN_PALETTE = { x: PAPER.red } as const;

/** 7×7 crescent moon. */
export const MOON_MAP = ['..xxx..', '.xx....', 'xx.....', 'xx.....', 'xx.....', '.xx....', '..xxx..'] as const;
export const MOON_PALETTE = { x: PAPER.mid } as const;

/** 8×8 campfire. y flame tip, o flame, r embers, w logs. */
export const FIRE_MAP = ['...y....', '..yy..y.', '..oyy.y.', '.ooyyoy.', '.ooooyo.', 'rooooor.', '.rrrrrr.', '..wwww..'] as const;
/** Ember art: the warm tones the kept pixel art (fire, sun, map regions) is drawn in on dark tiles. */
export const EMBER_ART = {
  tip: '#ffd28f',
  flame: '#ff8a1f',
  coal: '#d4580a',
  log: '#8b5e3c',
  chalk: '#f3f1ec',
  ash: '#a2a5ad',
  line: '#4b4e55',
} as const;

export const FIRE_PALETTE = { y: EMBER_ART.tip, o: EMBER_ART.flame, r: EMBER_ART.coal, w: EMBER_ART.log } as const;

/** Region landmarks, 7 wide. */
export const MOUNTAIN_MAP = ['...x...', '..xxx..', '.xxxxx.', '.xxxxx.', 'xxxxxxx'] as const;
export const DROP_MAP = ['...x...', '..xxx..', '.xxxxx.', '.xxxxx.', '..xxx..'] as const;
export const BOOK_MAP = ['xxx.xxx', 'x.xxx.x', 'x.xxx.x', 'x.xxx.x', 'xxxxxxx'] as const;
export const COINS_MAP = ['.xxxxx.', 'x.....x', '.xxxxx.', 'x.....x', '.xxxxx.'] as const;
export const MOON_SMALL_MAP = ['..xxx..', '.xx....', 'xx.....', '.xx....', '..xxx..'] as const;
export const TREE_MAP = ['..xxx..', '.xxxxx.', 'xxxxxxx', '.xxxxx.', '...x...', '...x...'] as const;
export const MID_PALETTE = { x: PAPER.mid } as const;
export const INK_PALETTE = { x: PAPER.ink } as const;

import type { Pillar } from '@/data/types';

/** The pillar colours (tokens.css), for pixel art drawn in a pillar's colour. */
export const PILLAR_ART: Record<Pillar, string> = { BODY: '#ff7a93', SKIN: '#4fd1c5', MIND: '#a996ff', WORK: '#62a8ff', DOPAMINE: '#b8e04f' };

export const PILLAR_ICON: Record<Pillar, readonly string[]> = {
  BODY: MOUNTAIN_MAP,
  SKIN: DROP_MAP,
  MIND: BOOK_MAP,
  WORK: COINS_MAP,
  DOPAMINE: MOON_SMALL_MAP,
};
