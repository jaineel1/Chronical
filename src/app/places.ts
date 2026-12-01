/**
 * The five places of the app and the screens in each. Pure: the shell asks which place a path belongs
 * to (for the current item of the navigation) and which siblings to draw in the strip under the top bar.
 * No route changes its path; this only groups them.
 */

export type PlaceId = 'home' | 'day' | 'journey' | 'brain' | 'more';

export interface PlaceScreen {
  /** Where the chip links. */
  to: string;
  /** The chip's word. */
  label: string;
}

export interface Place {
  id: PlaceId;
  label: string;
  /** Where the navigation item goes. */
  to: string;
  /** The sibling screens, in strip order; empty for Home and More (they draw no strip). */
  screens: readonly PlaceScreen[];
}

const DAY_HOSTED: readonly PlaceScreen[] = [
  { to: '/now', label: 'Now' },
  { to: '/upcoming', label: 'Coming up' },
  { to: '/food', label: 'Food' },
  { to: '/feelings', label: 'Feelings' },
  { to: '/morning', label: 'Morning' },
  { to: '/campfire', label: 'Campfire' },
  { to: '/brief', label: 'Brief' },
  { to: '/todos', label: 'To-do' },
  { to: '/week', label: 'Week' },
];

// Each chip says what its screen calls itself (Now, Morning, Campfire, Map, Progress are the game's own names).
// Standalone: Home is the Morning letter, so the Day has no Morning chip.
const DAY_STANDALONE: readonly PlaceScreen[] = DAY_HOSTED.filter((s) => s.to !== '/morning');

const JOURNEY: readonly PlaceScreen[] = [
  { to: '/journey', label: 'Path' },
  { to: '/goals', label: 'Goals' },
  { to: '/map', label: 'Map' },
  { to: '/trackers', label: 'Trackers' },
  { to: '/you', label: 'You' },
  { to: '/progress', label: 'Progress' },
  { to: '/study', label: 'Study' },
  { to: '/cut', label: 'Cut' },
  { to: '/work', label: 'Work' },
];

const BRAIN: readonly PlaceScreen[] = [
  { to: '/read', label: "Claude's read" },
  { to: '/notebook', label: 'Notebook' },
  { to: '/cards', label: 'Cards' },
  { to: '/people', label: 'People' },
  { to: '/web', label: 'Mind web' },
];

/** The five places, in navigation order. */
export function places(hosted: boolean): readonly Place[] {
  return [
    { id: 'home', label: 'Home', to: '/', screens: [] },
    { id: 'day', label: 'Day', to: '/now', screens: hosted ? DAY_HOSTED : DAY_STANDALONE },
    { id: 'journey', label: 'Journey', to: '/journey', screens: JOURNEY },
    { id: 'brain', label: 'Brain', to: '/read', screens: BRAIN },
    { id: 'more', label: 'More', to: '/more', screens: [] },
  ];
}

/** `/trackers/abc` is under `/trackers`; `/trackersx` is not. */
function under(path: string, base: string): boolean {
  return path === base || path.startsWith(`${base}/`);
}

function clean(pathname: string): string {
  const p = pathname.split(/[?#]/)[0] ?? '/';
  const trimmed = p.length > 1 ? p.replace(/\/+$/, '') : p;
  return trimmed || '/';
}

/** The screen of a place that a path is on (deep paths included), or undefined. */
export function screenOf(pathname: string, hosted: boolean): { place: Place; screen: PlaceScreen } | undefined {
  const path = clean(pathname);
  for (const place of places(hosted)) {
    for (const screen of place.screens) if (under(path, screen.to)) return { place, screen };
  }
  return undefined;
}

/**
 * Which place a path belongs to. `/` and `/talk` are Home (and `/morning` too where Home is the letter);
 * the strip screens belong to their place; `/edit/*`, `/vault/*`, `/sync`, `/more` and anything else are More.
 */
export function placeOf(pathname: string, hosted: boolean): PlaceId {
  const path = clean(pathname);
  if (path === '/' || under(path, '/talk')) return 'home';
  if (!hosted && under(path, '/morning')) return 'home';
  return screenOf(path, hosted)?.place.id ?? 'more';
}
