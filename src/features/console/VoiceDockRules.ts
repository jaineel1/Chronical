/**
 * Where the conversation is drawn. Pure, so the session and the dock agree without importing each other.
 *
 * - Home on a wide screen: the conversation stands as the column beside the tiles. No orb, no panel.
 * - Home on a phone: the orb opens the same sheet the Ask bar opens (Home draws it).
 * - Every other screen but the onboarding: the orb, and the conversation in place (a floating panel on a
 *   wide screen, the sheet on a phone).
 */
export function conversationOnScreen(pathname: string, desktop: boolean): boolean {
  return desktop && pathname === '/';
}

/** The orb floats here: everywhere the conversation is not already on screen, except the onboarding. */
export function dockShown(pathname: string, desktop: boolean): boolean {
  return !pathname.startsWith('/onboarding') && !conversationOnScreen(pathname, desktop);
}

/** The dock draws the conversation itself (Home on a phone has its own sheet, fed with Home's openers). */
export function dockDrawsTalk(pathname: string, desktop: boolean): boolean {
  return dockShown(pathname, desktop) && pathname !== '/';
}

/** The panel's id, for the orb's `aria-controls`. */
export const TALK_PANEL_ID = 'talk-panel';
