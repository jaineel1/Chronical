/**
 * Routines and goals that are no longer current (archived, done or parked; after "Start fresh", all of the old
 * setup) and a State of Me written before the fresh start. Every prompt that reads the mind web or the State of
 * Me treats them the same way: the web leaves out their nodes, and the State of Me is labelled as history.
 * Pure; the console, nightly and talk prompts share it.
 */
import type { Goal, Profile, Routine, WebEdge, WebNode } from '@/data/types';
import { formatLongDate } from '@/lib/dates';

/** What a prompt needs to know about the retired setup. */
export interface RetiredSetup {
  /** Ids of archived routines and of goals that are not active; their mind-web nodes are left out. */
  ids: string[];
  /** When the State of Me was written before the last fresh start: that fresh start (ISO). */
  stateOfMeBeforeFreshStart?: string;
}

/** The ISO fresh start a State of Me predates, when it does. */
export function stateOfMeBeforeFreshStart(profile: Pick<Profile, 'freshStartAt' | 'stateOfMeMd' | 'stateOfMeAt'> | undefined): string | undefined {
  const at = profile?.freshStartAt;
  return at && profile.stateOfMeMd?.trim() && (!profile.stateOfMeAt || profile.stateOfMeAt < at) ? at : undefined;
}

/** The retired setup of a game, read from its rows. */
export function retiredSetup(
  profile: Pick<Profile, 'freshStartAt' | 'stateOfMeMd' | 'stateOfMeAt'> | undefined,
  routines: readonly Pick<Routine, 'id' | 'archived'>[],
  goals: readonly Pick<Goal, 'id' | 'status'>[],
): RetiredSetup {
  return {
    ids: [...routines.filter((r) => r.archived).map((r) => r.id), ...goals.filter((g) => g.status !== 'active').map((g) => g.id)],
    stateOfMeBeforeFreshStart: stateOfMeBeforeFreshStart(profile),
  };
}

/** The mind web without the routine and goal nodes of retired ones, and without the edges that touch them. */
export function withoutRetired(web: { nodes: WebNode[]; edges: WebEdge[] }, retiredIds: readonly string[] | undefined): { nodes: WebNode[]; edges: WebEdge[] } {
  const retired = new Set(retiredIds ?? []);
  const nodes = web.nodes.filter((n) => !(n.refId && retired.has(n.refId) && (n.type === 'routine' || n.type === 'goal')));
  const kept = new Set(nodes.map((n) => n.id));
  return { nodes, edges: web.edges.filter((e) => kept.has(e.from) && kept.has(e.to)) };
}

/**
 * The State of Me block, labelled when it was written before the fresh start. `then` finishes the advice
 * ("propose a new one with set_state_of_me once the new setup is in"), when the prompt has a way to rewrite it.
 */
export function labelStateOfMe(block: string, beforeFreshStart: string | undefined, then?: string): string {
  if (!beforeFreshStart) return block;
  return `${block}\n\n(Written before they started fresh on ${formatLongDate(beforeFreshStart.slice(0, 10))}: it describes the old routines and goals. Read it as history, not as their setup now${then ? `, and ${then}` : ''}.)`;
}
