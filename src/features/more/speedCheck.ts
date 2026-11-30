/**
 * The speed check (/speed): three canned lines asked at each pace, with the real prompt and the real tool
 * schemas, so the paces can be tuned on the real page. Nothing is saved to the talk or the game: every tool
 * that writes is a stub that returns what a real call would ("Kept: ..."), and `look` (which only reads)
 * runs for real. No call is made unless he presses Run.
 */
import { gatherNightlyInput } from '@/features/campfire/gather';
import { voiceTools, type VoiceHost } from '@/features/console/commands';
import { readConsoleExtras } from '@/features/console/queries';
import type { SampleTool, Sampler } from '@/lib/claude/host';
import { buildConsoleContext, buildConsoleMessages, type ConsoleExtras } from '@/lib/prompt/console';
import type { NightlyInput } from '@/lib/prompt/nightly';
import { paceOptions, type Pace } from '@/lib/prompt/talk';

export const SPEED_LINES = ['slept 7 hours and did the gym', 'what is next today?', 'plan my tomorrow around a 10 am exam'] as const;
export const SPEED_PACES: readonly Pace[] = ['quick', 'steady', 'deep'];

export interface SpeedRun {
  line: string;
  pace: Pace;
  /** What answered: the model the host named, or the tier. */
  tier: string;
  promptChars: number;
  /** Milliseconds to the first streamed text; undefined when none came. */
  firstMs?: number;
  totalMs: number;
  /** Requests the host made: one, plus one for each round of tool calls. */
  rounds: number;
  tools: { name: string; input: string }[];
  reply: string;
  error?: string;
}

/** Compact JSON of a tool input, at most 300 characters. */
export function compactJson(v: unknown): string {
  let text: string;
  try {
    text = JSON.stringify(v) ?? '';
  } catch {
    text = String(v);
  }
  return text.length > 300 ? `${text.slice(0, 297)}...` : text;
}

/** What a writing tool would have said, without writing anything. */
function stubResult(name: string, input: Record<string, unknown>): unknown {
  const keys = Object.keys(input).filter((k) => input[k] !== undefined && input[k] !== null);
  const what = keys.length ? keys.join(', ') : 'nothing';
  switch (name) {
    case 'log':
      return { kept: [`Kept: ${what} in today's log`], problems: [] };
    case 'plan':
      return { date: typeof input.date === 'string' ? input.date : 'today', plan: Array.isArray(input.blocks) ? input.blocks.map((b) => compactJson(b)) : [], problems: [] };
    case 'remember':
      return { kept: [`Kept: ${what} in the mind web`], problems: [] };
    case 'propose':
      return { proposed: [`1. Kept: the proposal (${what}), waiting for a yes`], problems: [] };
    case 'decide':
      return { applied: [], waiting: [] };
    case 'show':
      return { kept: ['Kept: the screen is open'], problems: [] };
    case 'send_night_log':
      return { kept: ["Kept: tonight's log will be sent after this answer"], problems: [] };
    default:
      return { kept: [`Kept: ${what}`], problems: [] };
  }
}

/** A host that keeps nothing, moves nothing and sends nothing. */
function quietHost(date: string, now: Date, questDate?: string): VoiceHost {
  return {
    date,
    ...(questDate ? { questDate } : {}),
    turn: 1,
    now,
    navigate: () => undefined,
    focusPillar: () => undefined,
    requestNight: () => undefined,
    getPending: () => [],
    setPending: () => undefined,
    promptPending: [],
    keep: () => undefined,
  };
}

/**
 * The real tool schemas with stub executes: `look` reads for real, every other tool writes nothing. Each
 * call is recorded; a call that starts with nothing in flight and after a tick opens a new round.
 */
export function stubTools(real: readonly SampleTool[], record: (name: string, input: Record<string, unknown>) => void, onRound: () => void): SampleTool[] {
  let inFlight = 0;
  let open = false;
  return real.map((t) => ({
    ...t,
    execute: async (input: Record<string, unknown>, context?: { signal: AbortSignal }) => {
      if (!open) {
        open = true;
        onRound();
      }
      inFlight++;
      record(t.name, input);
      try {
        return t.name === 'look' ? await t.execute(input, context) : stubResult(t.name, input);
      } finally {
        inFlight--;
        setTimeout(() => {
          if (inFlight === 0) open = false;
        }, 0);
      }
    },
  }));
}

export interface SpeedPrompt {
  input: NightlyInput;
  extras: ConsoleExtras & { questDate?: string };
}

/** The game as the console reads it now, once for all nine runs. */
export async function readSpeedPrompt(date: string, now: Date): Promise<SpeedPrompt> {
  const [input, extras] = await Promise.all([gatherNightlyInput(date), readConsoleExtras(date, now, [], true)]);
  return { input, extras };
}

/** One line at one pace, timed. Never throws: a failure is in `error`. */
export async function runOne(sample: Sampler, prompt: SpeedPrompt, line: string, pace: Pace, opts: { clock?: () => number; signal?: AbortSignal } = {}): Promise<SpeedRun> {
  const clock = opts.clock ?? (() => performance.now());
  const { input, extras } = prompt;
  const context = buildConsoleContext(input, { ...extras, pace });
  const messages = buildConsoleMessages(context, [{ who: 'you', text: line }]);
  const tier = paceOptions(pace, { setup: extras.setup === true });
  const tools: SpeedRun['tools'] = [];
  let rounds = 1;
  const stubbed = stubTools(voiceTools(quietHost(input.date, new Date(), extras.questDate)), (name, i) => tools.push({ name, input: compactJson(i) }), () => rounds++);
  const start = clock();
  let firstMs: number | undefined;
  const base = { line, pace, promptChars: messages.reduce((n, m) => n + m.content.length, 0), tools };
  try {
    const result = await sample(messages, {
      ...tier,
      tools: stubbed,
      ...(opts.signal ? { signal: opts.signal } : {}),
      onText: () => {
        if (firstMs === undefined) firstMs = Math.round(clock() - start);
      },
    });
    return {
      ...base,
      tier: result.modelApplied ?? (result.modelTierApplied ? `${result.modelTierApplied} tier` : `${tier.modelTier} tier (asked)`),
      ...(firstMs !== undefined ? { firstMs } : {}),
      totalMs: Math.round(clock() - start),
      rounds,
      reply: result.text.trim(),
    };
  } catch (e) {
    const code = (e as { code?: unknown } | null)?.code;
    const message = (e as { message?: unknown } | null)?.message;
    return {
      ...base,
      tier: `${tier.modelTier} tier (asked)`,
      ...(firstMs !== undefined ? { firstMs } : {}),
      totalMs: Math.round(clock() - start),
      rounds,
      reply: '',
      error: [typeof code === 'string' ? code : '', typeof message === 'string' ? message : ''].filter(Boolean).join(': ') || 'failed',
    };
  }
}

/** Every line at every pace, one after another (so one run does not slow the next), in line order. */
export async function runSpeedCheck(
  sample: Sampler,
  prompt: SpeedPrompt,
  onRun: (run: SpeedRun) => void,
  opts: { clock?: () => number; signal?: AbortSignal } = {},
): Promise<SpeedRun[]> {
  const out: SpeedRun[] = [];
  for (const line of SPEED_LINES) {
    for (const pace of SPEED_PACES) {
      if (opts.signal?.aborted) return out;
      const run = await runOne(sample, prompt, line, pace, opts);
      out.push(run);
      onRun(run);
    }
  }
  return out;
}

const PACE_LABEL: Record<Pace, string> = { quick: 'Fast', steady: 'Balanced', deep: 'Deep' };
export function paceLabel(p: Pace): string {
  return PACE_LABEL[p];
}

/** The results as plain text, for "Copy results". */
export function speedResultsText(runs: readonly SpeedRun[]): string {
  const head = 'line | pace | answered by | prompt chars | first text ms | total ms | rounds | tools';
  const rows = runs.map((r) =>
    [
      r.line,
      paceLabel(r.pace),
      r.tier,
      r.promptChars,
      r.firstMs ?? '-',
      r.totalMs,
      r.rounds,
      r.tools.length ? r.tools.map((t) => `${t.name} ${t.input}`).join('; ') : '-',
    ].join(' | ') + `\n  reply: ${r.error ? `[${r.error}] ` : ''}${r.reply.replace(/\s+/g, ' ')}`,
  );
  return [head, ...rows].join('\n');
}
