/**
 * One round for something to log. At the quick and steady paces Claude is told to write its short reply
 * first and call the tools in the same turn. When every call of that first round has come back clean, and
 * the reply has already streamed to the end of a sentence, the page ends the answer there: the host would
 * otherwise send the whole prompt again for a second round only to hear "Done." Aborting also stops the
 * player's usage. Pure apart from a timer; `session.tsx` wires it.
 */
import type { SampleTool } from '@/lib/claude/host';

/** Tools after which nothing is left for Claude to read or say. Never `look`, `propose` or `send_night_log`. */
export const EARLY_TOOLS: ReadonlySet<string> = new Set(['log', 'plan', 'remember', 'show', 'decide']);

/** Keys of a tool result that say something was skipped or needs a word from Claude. */
const TROUBLE_KEYS = ['problems', 'failed', 'overlaps', 'skipped'] as const;

/** True when a tool result reports no problem, failure, clash or skip (also inside a plan's own result). */
export function cleanResult(value: unknown, depth = 0): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value !== 'object') return true;
  const o = value as Record<string, unknown>;
  for (const k of TROUBLE_KEYS) {
    const v = o[k];
    if (Array.isArray(v) ? v.length > 0 : typeof v === 'string' && v.trim() !== '') return false;
  }
  return depth > 1 || o.plan === undefined || typeof o.plan !== 'object' || cleanResult(o.plan, depth + 1);
}

/** The streamed text ends a sentence: ". ", "?", "!" or an ellipsis, maybe inside closing quotes or brackets. */
export function endsSentence(text: string): boolean {
  return /[.!?…]["'’”)\]]*\s*$/.test(text.trim()) && text.trim().length > 1;
}

export interface FirstRound {
  /** The tools with their execute wrapped, to hand to the sampler. */
  tools: SampleTool[];
  /** True once the first round has settled (whatever was decided). */
  readonly settled: boolean;
}

/**
 * Watches the first round of tool calls. When none is in flight any more (checked again after a tick, so
 * calls of one round that start one after another count as one round), `onSettled(clean)` is called once:
 * `clean` is true when every call was one of EARLY_TOOLS and none threw or reported trouble. A call that
 * starts after that belongs to a later round and is only passed through.
 */
export function watchFirstRound(tools: readonly SampleTool[], onSettled: (clean: boolean) => void, tick: (fn: () => void) => void = (fn) => void setTimeout(fn, 0)): FirstRound {
  let inFlight = 0;
  let started = false;
  let clean = true;
  let decided = false;
  const check = () => {
    if (decided || inFlight > 0 || !started) return;
    tick(() => {
      if (decided || inFlight > 0) return;
      decided = true;
      onSettled(clean);
    });
  };
  const wrapped = tools.map(
    (t): SampleTool => ({
      ...t,
      execute: (input, context) => {
        if (decided) return t.execute(input, context);
        started = true;
        inFlight++;
        if (!EARLY_TOOLS.has(t.name)) clean = false;
        const settle = (ok: boolean) => {
          if (!ok) clean = false;
          inFlight--;
          check();
        };
        let out: unknown;
        try {
          out = t.execute(input, context);
        } catch (e) {
          settle(false);
          throw e;
        }
        return Promise.resolve(out).then(
          (v) => {
            settle(cleanResult(v));
            return v;
          },
          (e: unknown) => {
            settle(false);
            throw e;
          },
        );
      },
    }),
  );
  return {
    tools: wrapped,
    get settled() {
      return decided;
    },
  };
}
