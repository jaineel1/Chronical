/**
 * "Send tonight's log", from the console: the same three steps the Campfire's hand-off takes (close
 * the night with exactly what is sent, ask Claude for the letter, read the reply into the game).
 */
import { gatherKnownNouns, gatherNightlyInput } from '@/features/campfire/gather';
import { acceptReply, sendNight, type SendContext } from '@/features/campfire/nightFlow';
import { tierFor, type Sampler } from '@/lib/claude/host';
import { buildNightlyPrompt } from '@/lib/prompt/nightly';
import { MODEL_LABEL } from '@/lib/prompt/shared';
import type { HandoffResult } from '@/ui/PromptHandoff';

export async function runNight(date: string, sampler: Sampler, opts: { signal?: AbortSignal; onProgress?: (chars: number) => void } = {}): Promise<HandoffResult> {
  const input = await gatherNightlyInput(date);
  const promptMd = buildNightlyPrompt(input);
  const model = input.deepMode ? MODEL_LABEL.deep : MODEL_LABEL.nightly;
  const ctx: SendContext = { promptMd, model, kind: input.deepMode ? 'deep' : 'nightly' };
  await sendNight(date, ctx);
  const { text } = await sampler(promptMd, { modelTier: tierFor(model), cache: false, signal: opts.signal, onText: (p) => opts.onProgress?.(p.text.length) });
  return acceptReply(date, text, { ...ctx, knownNouns: await gatherKnownNouns() });
}
