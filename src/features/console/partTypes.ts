/**
 * Parts: how a feature outside the console gives Claude something to do without a ninth tool.
 *
 * The host allows eight tools and they are all in use. So a feature (the notebook, trackers, cards,
 * what is coming up) writes ONE part: fields it adds to `log`, `plan` or `remember`, kinds it adds to
 * `look`, screens it adds to `show`, a block of context and a few rules for the prompt, and an
 * example of every field for the drift test. `parts.ts` lists the parts; the tools, the prompt and
 * the tests read that list. A feature never edits commands.ts, look.ts or the prompt for this.
 *
 * Types only: a part file may import this freely. A part file must NOT import commands.ts, look.ts
 * or parts.ts at run time (they import the parts, and a circle would leave one side undefined);
 * `raw.ts` and `match.ts` have what a part needs to read input and find things by name.
 */
import type { Raw } from './raw';

/** The tools a part can add fields to. */
export type PartTool = 'log' | 'plan' | 'remember';

/** One call of a tool, as a part sees it. */
export interface PartRun {
  /** Today's day key (the game day, 4 AM rollover). */
  date: string;
  now: Date;
  /**
   * Record one thing written: it goes back to Claude in the tool result and shows under the reply
   * as a chip on the part's shelf. One short line, in the player's words where possible.
   */
  keep(text: string): void;
  /** Record one thing skipped and why, for Claude to say or ask about. A plain sentence. */
  problem(text: string): void;
}

export interface PartSpace {
  /** The path the screens live under ('/feelings'); deeper paths count. */
  path: string;
  /** What the prompt calls the place: "the Feelings screen". */
  label: string;
  /** How to talk while he is there. At most 900 characters. */
  rules: string;
  /**
   * What exactly is open (the goal on screen, the day shown), read fresh for the message: a line or
   * two of plain text, or undefined for nothing. Cheap: one or two indexed reads.
   */
  note?(pathname: string, at: { date: string; now: Date }): Promise<string | undefined>;
  /**
   * How much thought a line said here gets when thinking is on Auto: 'steady' never uses the fastest
   * model (a place where care matters more than speed). Left out: the line decides, as anywhere.
   */
  pace?: 'steady';
}

export interface AssistantPart {
  /** Short and unique: 'notebook', 'trackers'. */
  id: string;
  /** Where its chips live: the name shown before each kept line, and the screen a chip opens. */
  shelf: { label: string; path?: string };
  /**
   * Top-level fields this part adds to a tool's input, as JSON schema properties. Keep them small
   * and shallow: the whole tool schema must stay under 4,096 bytes and 7 levels deep. A field that
   * would nest deeper is declared as a plain object or array of objects and explained in `toolNotes`.
   */
  fields?: Partial<Record<PartTool, Record<string, unknown>>>;
  /**
   * Runs when the tool is called, once per call, after the tool's own fields. Reads only its own
   * fields from `input` and must do nothing (no keep, no problem) when none of them is given.
   */
  run?: Partial<Record<PartTool, (input: Raw, run: PartRun) => Promise<void>>>;
  /**
   * Kinds added to look's `what`, each with its reader. A reader gets the whole look input (`name`,
   * `query`, `date`, `from`, `to` are there) and returns compact text, at most a few thousand
   * characters. Throw an Error with a plain sentence when the ask cannot be met.
   */
  looks?: Record<string, (input: Raw, at: { date: string }) => Promise<string>>;
  /** Screens `show` can open: the word Claude uses, the path, and how the result names it. */
  screens?: Record<string, { path: string; label: string }>;
  /** A clause added to a tool's description (which the model reads before the prompt). At most 160 characters each. */
  describe?: Partial<Record<PartTool | 'look', string>>;
  /**
   * Lines for the prompt's "How the tools work": what each field means and when to use it. Must name
   * every field this part adds, by its exact name (the drift test checks), and use no other camelCase word.
   */
  toolNotes?: string;
  /** A section of standing rules for Claude: when to use this part, and how to guide with it. */
  rules?: { title: string; body: string };
  /**
   * The block of context for the prompt: what Claude should know right now, as markdown starting
   * with a `## Heading` line. Undefined when there is nothing to say. Aim under 1,200 characters.
   */
  context?(at: { date: string; now: Date }): Promise<string | undefined>;
  /**
   * The feature's own screens as a place to talk from. A line said or typed while he is on a path under
   * `path` (the conversation on that screen, or the orb floating over it) reaches Claude with these
   * rules and this note, and only then. Use it for a way of talking that belongs to the place (listen
   * first on the Feelings screen; advise on the goal that is open) rather than for standing rules.
   */
  space?: PartSpace;
  /**
   * For the drift test: inputs that between them use every field the part adds, and one look per
   * kind. `setup` runs first, on an empty game with a profile, to create whatever the examples need.
   */
  examples?: { setup?: () => Promise<void>; log?: Raw; plan?: Raw; remember?: Raw; looks?: Raw[] };
}
