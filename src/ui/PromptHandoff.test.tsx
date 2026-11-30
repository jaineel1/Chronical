import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PromptHandoff } from './PromptHandoff';

const g = globalThis as { claude?: unknown };

afterEach(() => {
  delete g.claude;
});

function withClaude(sample: (...args: unknown[]) => Promise<{ text: string; truncated: boolean }>) {
  g.claude = { use: async (name: string) => (name === 'sample' ? sample : null) };
}

describe('PromptHandoff', () => {
  it('offers only copy and paste when Claude is not on the page', async () => {
    render(<PromptHandoff promptMd="PROMPT" model="Opus" onReply={async () => ({ ok: true })} />);
    expect(screen.getByTestId('copy-prompt')).toHaveTextContent('Copy the prompt');
    expect(screen.queryByTestId('ask-claude')).toBeNull();
  });

  it('asks Claude on the page and hands the answer to onReply', async () => {
    const sample = vi.fn(async () => ({ text: '## BRIEF\nHello.', truncated: false }));
    withClaude(sample);
    const onReply = vi.fn(async () => ({ ok: true, message: 'Letter saved.' }));
    const onCopied = vi.fn();
    render(<PromptHandoff promptMd="PROMPT" model="Opus" copyLabel="Send tonight's log" onReply={onReply} onCopied={onCopied} />);
    const ask = await screen.findByTestId('ask-claude');
    expect(ask).toHaveTextContent("Send tonight's log");
    expect(screen.getByTestId('copy-prompt')).toHaveTextContent('Copy the prompt instead');
    fireEvent.click(ask);
    await screen.findByText('Letter saved.');
    expect(onCopied).toHaveBeenCalledWith(true);
    expect(sample).toHaveBeenCalledWith('PROMPT', expect.objectContaining({ modelTier: 'complex' }));
    expect(onReply).toHaveBeenCalledWith('## BRIEF\nHello.');
  });

  it('keeps a reply that does not parse in the box, with the reason', async () => {
    withClaude(async () => ({ text: 'no headers here', truncated: false }));
    render(<PromptHandoff promptMd="PROMPT" model="Sonnet" onReply={async () => ({ ok: false, error: 'No ## BRIEF section.' })} />);
    fireEvent.click(await screen.findByTestId('ask-claude'));
    await screen.findByText('No ## BRIEF section.');
    expect(screen.getByTestId('reply-text')).toHaveValue('no headers here');
  });

  it('says so when Claude cannot answer, and stays usable', async () => {
    withClaude(async () => {
      throw { code: 'rate_limited', message: 'slow down' };
    });
    render(<PromptHandoff promptMd="PROMPT" model="Sonnet" onReply={async () => ({ ok: true })} />);
    fireEvent.click(await screen.findByTestId('ask-claude'));
    await screen.findByText(/at its limit/);
    await waitFor(() => expect(screen.getByTestId('ask-claude')).not.toBeDisabled());
  });
});
