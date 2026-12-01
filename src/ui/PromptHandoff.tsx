import { useState, type ReactNode } from 'react';
import { CLAUDE_NEW_CHAT_URL, copyText, readClipboard } from '@/lib/clipboard';
import { describeHostFailure, tierFor } from '@/lib/claude/host';
import { useSampler } from '@/lib/claude/useHost';
import { estimateTokens, formatTokens } from '@/lib/prompt/shared';
import { Button, TextArea } from './primitives';

export interface HandoffResult {
  ok: boolean;
  /** Shown under the paste box when ok is false, e.g. "No ## BRIEF section. Kept as a draft." */
  error?: string;
  /** Shown briefly when ok is true, e.g. "Letter saved. See you in the morning." */
  message?: string;
}

export interface PromptHandoffProps {
  /** The full markdown to copy. */
  promptMd: string;
  /** Human model name shown next to the button: "Haiku", "Sonnet". */
  model: string;
  /** Called with the pasted reply. Return ok:false with an error to keep the text in the box. */
  onReply: (replyMd: string) => Promise<HandoffResult>;
  /**
   * Called when the player presses the copy button, whether or not the clipboard accepted the text
   * (when it did not, the text is shown for manual copying). Use it to mark the prompt as sent.
   */
  onCopied?: (copyOk: boolean) => void | Promise<void>;
  copyLabel?: string;
  pastePlaceholder?: string;
  /** Pre-fill the paste box (e.g. a kept raw draft). */
  initialReply?: string;
  /** Extra content between the buttons and the paste box (hints, the compiled prompt preview). */
  children?: ReactNode;
  /** Hide the paste half (for flows that only need the copy). */
  hidePaste?: boolean;
}

/**
 * The one hand-off every Claude flow uses: Copy prompt → Open Claude → paste the reply here.
 * In the claude.ai artifact build Claude is on the page, so the first button asks it directly and
 * hands the answer to `onReply`; copy and paste stay underneath as the second way.
 * Shows the token estimate the way the mockups do ("About 9,200 tokens").
 */
export function PromptHandoff({
  promptMd,
  model,
  onReply,
  onCopied,
  copyLabel,
  pastePlaceholder,
  initialReply = '',
  children,
  hidePaste = false,
}: PromptHandoffProps) {
  const [copied, setCopied] = useState<'idle' | 'ok' | 'failed'>('idle');
  const [showRaw, setShowRaw] = useState(false);
  const [reply, setReply] = useState(initialReply);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<HandoffResult | null>(null);
  const tokens = estimateTokens(promptMd);
  const sampler = useSampler();
  const [asking, setAsking] = useState<number | null>(null);

  /** Ask Claude on this page: the prompt counts as sent, then the answer goes where a paste would. */
  async function ask() {
    if (!sampler || asking !== null) return;
    setResult(null);
    setAsking(0);
    try {
      await onCopied?.(true);
      const { text, truncated } = await sampler(promptMd, { modelTier: tierFor(model), cache: false, onText: (p) => setAsking(p.text.length) });
      const r = await onReply(text);
      if (r.ok) {
        setResult(r);
      } else {
        // Keep what Claude wrote in the box, so it can be read, fixed by hand and used.
        setReply(text);
        setResult(truncated ? { ok: false, error: `Claude's reply was cut short. ${r.error ?? ''}`.trim() } : r);
      }
    } catch (e) {
      const partial = (e as { text?: unknown } | null)?.text;
      if (typeof partial === 'string' && partial.trim()) setReply(partial);
      setResult({ ok: false, error: describeHostFailure(e) });
    } finally {
      setAsking(null);
    }
  }

  // Take a new initialReply (a draft saved by the parent) during render, not in an effect: an effect
  // runs after the box is on screen, and a paste landing in between would be wiped by the late reset.
  const [seenInitial, setSeenInitial] = useState(initialReply);
  if (initialReply !== seenInitial) {
    setSeenInitial(initialReply);
    setReply(initialReply);
  }

  async function copy() {
    const ok = await copyText(promptMd);
    setCopied(ok ? 'ok' : 'failed');
    if (!ok) setShowRaw(true);
    await onCopied?.(ok);
  }

  async function pasteFromClipboard() {
    const text = await readClipboard();
    if (text) setReply(text);
  }

  async function submit() {
    if (!reply.trim()) return;
    setBusy(true);
    setResult(null);
    try {
      const r = await onReply(reply);
      setResult(r);
      if (r.ok) setReply('');
    } catch (e) {
      setResult({ ok: false, error: e instanceof Error ? e.message : 'Something went wrong reading that reply.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        {sampler ? (
          <Button size="lg" onClick={() => void ask()} disabled={asking !== null} data-testid="ask-claude">
            {asking === null ? (copyLabel ?? 'Ask Claude') : asking > 0 ? `Claude is writing, ${asking.toLocaleString('en-IN')} characters` : 'Claude is reading'}
          </Button>
        ) : null}
        <Button size={sampler ? 'md' : 'lg'} variant={sampler ? 'outline' : 'primary'} onClick={copy} data-testid="copy-prompt">
          {copied === 'ok' ? 'Copied. Now paste it into Claude' : sampler ? 'Copy the prompt instead' : (copyLabel ?? 'Copy the prompt')}
        </Button>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <span className="text-[13px] text-ash">
            For {model}. About {formatTokens(tokens)} tokens.
          </span>
          <span className="flex gap-4">
            <a href={CLAUDE_NEW_CHAT_URL} target="_blank" rel="noopener noreferrer" className="link">
              Open Claude
            </a>
            <Button variant="text" onClick={() => setShowRaw((v) => !v)}>
              {showRaw ? 'Hide text' : 'Show text'}
            </Button>
          </span>
        </div>
        {copied === 'failed' ? <span className="text-bad">Copy was blocked. Select the text below and copy it yourself.</span> : null}
        {showRaw ? <TextArea readOnly value={promptMd} rows={10} onFocus={(e) => e.currentTarget.select()} data-testid="prompt-text" /> : null}
      </div>

      {children}

      {!hidePaste ? (
        <div className="flex flex-col gap-3 rounded-inner border-[1.5px] border-dashed border-line p-3">
          <TextArea
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            rows={6}
            placeholder={pastePlaceholder ?? 'Paste the reply here.'}
            data-testid="reply-text"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="text" onClick={pasteFromClipboard}>
              Paste from clipboard
            </Button>
            <Button variant="outline" onClick={submit} disabled={busy || !reply.trim()} data-testid="use-reply">
              {busy ? 'Reading…' : 'Use this reply'}
            </Button>
          </div>
          {result?.error ? <span className="text-bad">{result.error}</span> : null}
          {result?.ok && result.message ? <span className="text-ash">{result.message}</span> : null}
        </div>
      ) : null}
    </div>
  );
}
