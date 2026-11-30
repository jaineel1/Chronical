import { describe, expect, it } from 'vitest';
import { voiceTools, type VoiceHost } from './commands';

/** Levels of nesting the way the host counts them: the schema object is 1, each object or array inside adds 1. */
function depth(value: unknown): number {
  if (value === null || typeof value !== 'object') return 0;
  const inner = Array.isArray(value) ? value : Object.values(value as Record<string, unknown>);
  return 1 + Math.max(0, ...inner.map(depth));
}

const host = {
  date: '2026-11-25',
  questDate: '2026-11-25',
  turn: 1,
  now: new Date('2026-11-25T12:00:00'),
  navigate: () => undefined,
  focusPillar: () => undefined,
  requestNight: () => undefined,
  getPending: () => [],
  setPending: () => undefined,
  keep: () => undefined,
} as unknown as VoiceHost;

describe('tool schemas against the host', () => {
  it('has exactly the eight tools the host allows, each within its size limits', () => {
    const tools = voiceTools(host);
    expect(tools.map((t) => t.name)).toEqual(['log', 'plan', 'propose', 'decide', 'remember', 'look', 'show', 'send_night_log']);
    for (const tool of tools) {
      // The host refuses a schema over 4 KiB and a description over 1 KiB; stay a little inside both.
      expect(`${tool.name}: ${JSON.stringify(tool.inputSchema).length <= 3900}`).toBe(`${tool.name}: true`);
      expect(`${tool.name}: ${tool.description.length <= 1000}`).toBe(`${tool.name}: true`);
    }
  });

  it('counts nesting the way the host reported it', () => {
    expect(depth({ type: 'object', properties: { a: { type: 'string' } } })).toBe(3);
    expect(depth({ type: 'object', properties: { a: { type: 'array', items: { type: 'string', enum: ['x'] } } } })).toBe(5);
  });

  // Found on the real host: "tools[2] (propose): inputSchema nests deeper than 8" rejects the whole request.
  it('keeps every tool schema at 7 levels or fewer, one inside the limit of 8', () => {
    for (const tool of voiceTools(host)) {
      expect(`${tool.name}: ${depth(tool.inputSchema)}`).toBe(`${tool.name}: ${Math.min(depth(tool.inputSchema), 7)}`);
    }
  });
});
