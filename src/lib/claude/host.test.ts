import { afterEach, describe, expect, it } from 'vitest';
import { describeHostFailure, getHostStoreAccess, getHostUserId, getSampler, isHosted, tierFor } from './host';

const g = globalThis as { claude?: unknown };

afterEach(() => {
  delete g.claude;
});

describe('host bridge', () => {
  it('is absent outside an artifact', async () => {
    expect(isHosted()).toBe(false);
    expect(await getSampler()).toBeNull();
    expect(await getHostUserId()).toBeNull();
  });

  it('hands out what the host grants and null for the rest', async () => {
    const sample = async () => ({ text: 'ready', truncated: false });
    g.claude = { use: async (name: string) => (name === 'sample' ? sample : name === 'user' ? { id: async () => 'u1' } : null) };
    expect(isHosted()).toBe(true);
    expect(await getSampler()).toBe(sample);
    expect(await getHostUserId()).toBe('u1');
  });

  it('treats a host that throws as absent', async () => {
    g.claude = {
      use: async () => {
        throw new Error('no');
      },
    };
    expect(await getSampler()).toBeNull();
  });

  it('maps model names to tiers', () => {
    expect(tierFor('Opus')).toBe('complex');
    expect(tierFor('Sonnet')).toBe('default');
    expect(tierFor('Haiku')).toBe('quick');
  });

  it('describes failures without exclamation marks', () => {
    expect(describeHostFailure({ code: 'rate_limited', message: 'x' })).toMatch(/limit/);
    expect(describeHostFailure({ code: 'not_granted' })).toMatch(/allowed/);
    expect(describeHostFailure({ code: 'other', message: 'boom' })).toBe('Claude could not answer: boom');
  });

  it('gives every known failure code its own plain sentence', () => {
    for (const code of ['prompt_too_large', 'upstream_error', 'empty_completion', 'tools_unavailable']) {
      for (const canCopyPrompt of [true, false]) {
        const text = describeHostFailure({ code, message: 'raw internals' }, { canCopyPrompt });
        expect(text).not.toMatch(/raw internals|could not answer:/);
        expect(text).not.toContain('!');
      }
    }
  });

  it('shows the host\'s reason for a request it will not take, since only the page can fix it', () => {
    expect(describeHostFailure({ code: 'invalid_request', message: 'tools: too many' }, { canCopyPrompt: false })).toBe(
      'Claude could not take that request (tools: too many). Try again in a new talk.',
    );
    expect(describeHostFailure({ code: 'invalid_request' })).toBe('Claude could not take that request. Try again, or copy the prompt instead.');
  });

  it('only points at a prompt to copy where the screen has one', () => {
    const codes = ['sampling_disabled', 'not_granted', 'rate_limited', 'prompt_too_large', 'upstream_error', 'invalid_request', 'tools_unavailable', 'other'];
    for (const code of codes) {
      expect(describeHostFailure({ code }, { canCopyPrompt: false })).not.toMatch(/copy the prompt/i);
    }
    expect(describeHostFailure({ code: 'rate_limited' })).toMatch(/copy the prompt/);
    expect(describeHostFailure({ code: 'prompt_too_large' }, { canGoShallow: true })).toMatch(/deep mode off/);
    expect(describeHostFailure({ code: 'prompt_too_large' }, { canCopyPrompt: false })).toMatch(/new talk/);
  });

  it('tells "no store here" from "asking failed"', async () => {
    expect(await getHostStoreAccess()).toMatchObject({ state: 'absent' });
    const db = { doc: () => ({}) };
    g.claude = { use: async (name: string) => (name === 'db' ? db : name === 'user' ? { id: async () => 'u1' } : null) };
    expect(await getHostStoreAccess()).toEqual({ state: 'ok', db, userId: 'u1' });
    g.claude = { use: async (name: string) => (name === 'user' ? { id: async () => 'u1' } : null) };
    expect(await getHostStoreAccess()).toEqual({ state: 'absent', missing: 'db' });
    g.claude = { use: async (name: string) => (name === 'db' ? db : { id: async () => null }) };
    expect(await getHostStoreAccess()).toEqual({ state: 'absent', missing: 'user' });
    g.claude = {
      use: async () => {
        throw new Error('bridge down');
      },
    };
    expect(await getHostStoreAccess()).toEqual({ state: 'error', message: 'bridge down' });
    g.claude = { use: async () => ({ id: async () => Promise.reject(new Error('no id')) }) };
    expect(await getHostStoreAccess()).toEqual({ state: 'error', message: 'no id' });
  });
});

describe('photo failures', () => {
  it('say plainly what to do', () => {
    expect(describeHostFailure({ code: 'images_unavailable' })).toBe('This view cannot send photos to Claude. Send the words without the photo.');
    expect(describeHostFailure({ code: 'image_rejected', message: 'too big' })).toBe('Claude could not take that photo. Use a JPEG or PNG, or a smaller one.');
  });
});
