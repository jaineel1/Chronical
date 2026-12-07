/** The list of parts, and what the tools, the prompt and the tests need from it. See partTypes.ts. */
import { calendarPart } from '@/features/calendar/part';
import { cardsPart } from '@/features/cards/part';
import { feelingsPart } from '@/features/feelings/part';
import { foodPart } from '@/features/food/part';
import { goalsPart } from '@/features/goals/part';
import { moneyPart } from '@/features/money/part';
import { notebookPart } from '@/features/notebook/part';
import { programsPart } from '@/features/programs/part';
import { trackersPart } from '@/features/trackers/part';
import { upcomingPart } from '@/features/upcoming/part';
import { briefPart } from '@/features/brief/part';
import { todosPart } from '@/features/todos/part';
import { studyPart } from '@/features/study/part';
import { healthPart } from '@/features/health/part';
import { coachPart } from '@/features/coach/part';
import { weekPart } from '@/features/week/part';
import { cutPart } from '@/features/cut/part';
import { workPart } from '@/features/work/part';
import { microsPart } from '@/features/micros/part';
import type { AssistantPart, PartRun, PartSpace, PartTool } from './partTypes';
import type { Raw } from './raw';

/** In prompt order. */
export const PARTS: readonly AssistantPart[] = [upcomingPart, programsPart, goalsPart, trackersPart, foodPart, microsPart, feelingsPart, notebookPart, cardsPart, calendarPart, briefPart, moneyPart, todosPart, studyPart, healthPart, coachPart, weekPart, cutPart, workPart];

/** The fields every part adds to one tool, merged. A name two parts both use is a bug: the tests refuse it. */
export function partFields(tool: PartTool, parts: readonly AssistantPart[] = PARTS): Record<string, unknown> {
  return Object.assign({}, ...parts.map((p) => p.fields?.[tool] ?? {})) as Record<string, unknown>;
}

/** The clauses parts add to a tool's description, each starting with a space. */
export function partDescribe(tool: PartTool | 'look', parts: readonly AssistantPart[] = PARTS): string {
  return parts
    .map((p) => p.describe?.[tool]?.trim())
    .filter((s): s is string => !!s)
    .map((s) => ` ${s}`)
    .join('');
}

export function partScreens(parts: readonly AssistantPart[] = PARTS): Record<string, { path: string; label: string }> {
  return Object.assign({}, ...parts.map((p) => p.screens ?? {})) as Record<string, { path: string; label: string }>;
}

export function partLookKinds(parts: readonly AssistantPart[] = PARTS): string[] {
  return parts.flatMap((p) => Object.keys(p.looks ?? {}));
}

/** The reader of a look kind a part added, if any part has it. */
export function partLook(what: string, parts: readonly AssistantPart[] = PARTS): ((input: Raw, at: { date: string }) => Promise<string>) | undefined {
  for (const p of parts) {
    const reader = p.looks?.[what];
    if (reader) return reader;
  }
  return undefined;
}

/** The space a path belongs to: the part whose `space.path` it is under, the deepest when several match. */
export function partSpaceFor(pathname: string, parts: readonly AssistantPart[] = PARTS): { part: AssistantPart; space: PartSpace } | undefined {
  const path = (pathname.split(/[?#]/)[0] ?? '/').replace(/\/+$/, '') || '/';
  let best: { part: AssistantPart; space: PartSpace } | undefined;
  for (const part of parts) {
    const space = part.space;
    if (!space) continue;
    const base = space.path.replace(/\/+$/, '');
    if (path !== base && !path.startsWith(`${base}/`)) continue;
    if (!best || base.length > best.space.path.replace(/\/+$/, '').length) best = { part, space };
  }
  return best;
}

export interface PartKept {
  part: AssistantPart;
  text: string;
}

export interface PartsResult {
  kept: PartKept[];
  problems: string[];
}

/**
 * Give one tool call to every part that reads that tool. A part that throws loses only its own
 * work: the sentence it threw becomes a problem and the others still run.
 */
export async function runParts(tool: PartTool, input: Raw, at: { date: string; now: Date }, parts: readonly AssistantPart[] = PARTS): Promise<PartsResult> {
  const result: PartsResult = { kept: [], problems: [] };
  for (const part of parts) {
    const fn = part.run?.[tool];
    if (!fn) continue;
    const run: PartRun = {
      date: at.date,
      now: at.now,
      keep: (text) => result.kept.push({ part, text }),
      problem: (text) => result.problems.push(text),
    };
    try {
      await fn(input, run);
    } catch (e) {
      result.problems.push(e instanceof Error && e.message ? e.message : `${part.shelf.label} could not be written.`);
    }
  }
  return result;
}

/** True when the input has at least one of the fields parts add to this tool. */
export function hasPartFields(tool: PartTool, input: Raw, parts: readonly AssistantPart[] = PARTS): boolean {
  return Object.keys(partFields(tool, parts)).some((k) => input[k] !== undefined && input[k] !== null && input[k] !== '');
}

/** What the prompt carries for the parts: rules and tool notes always, context blocks as read now. */
export interface PartPrompt {
  rules: { title: string; body: string }[];
  toolNotes: string[];
  blocks: string[];
}

export function partPromptStatic(parts: readonly AssistantPart[] = PARTS): Pick<PartPrompt, 'rules' | 'toolNotes'> {
  return {
    rules: parts.map((p) => p.rules).filter((r): r is { title: string; body: string } => !!r && !!r.body.trim()),
    toolNotes: parts.map((p) => p.toolNotes?.trim()).filter((s): s is string => !!s),
  };
}

/** Every part's context block, in order. A part that fails to read says nothing. */
export async function readPartPrompt(at: { date: string; now: Date }, parts: readonly AssistantPart[] = PARTS): Promise<PartPrompt> {
  const blocks = await Promise.all(parts.map((p) => (p.context ? p.context(at).catch(() => undefined) : Promise.resolve(undefined))));
  return { ...partPromptStatic(parts), blocks: blocks.map((b) => b?.trim()).filter((b): b is string => !!b) };
}
