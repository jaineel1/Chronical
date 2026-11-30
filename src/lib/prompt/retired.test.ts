import { describe, expect, it } from 'vitest';
import type { WebEdge, WebNode } from '@/data/types';
import { labelStateOfMe, retiredSetup, stateOfMeBeforeFreshStart, withoutRetired } from './retired';

const node = (id: string, type: WebNode['type'], refId?: string) => ({ id, type, label: id, refId }) as WebNode;
const edge = (from: string, to: string) => ({ id: `${from}-${to}`, from, to }) as WebEdge;

describe('retired setup', () => {
  it('collects archived routines and goals that are not active', () => {
    const r = retiredSetup(
      undefined,
      [
        { id: 'r1', archived: true },
        { id: 'r2', archived: false },
      ],
      [
        { id: 'g1', status: 'active' },
        { id: 'g2', status: 'paused' },
        { id: 'g3', status: 'done' },
      ],
    );
    expect(r).toEqual({ ids: ['r1', 'g2', 'g3'], stateOfMeBeforeFreshStart: undefined });
  });

  it('marks a State of Me written before the fresh start, and only then', () => {
    const at = '2026-11-20T10:00:00.000Z';
    expect(stateOfMeBeforeFreshStart({ freshStartAt: at, stateOfMeMd: 'x', stateOfMeAt: '2026-11-19T10:00:00.000Z' })).toBe(at);
    expect(stateOfMeBeforeFreshStart({ freshStartAt: at, stateOfMeMd: 'x' })).toBe(at);
    expect(stateOfMeBeforeFreshStart({ freshStartAt: at, stateOfMeMd: 'x', stateOfMeAt: '2026-11-21T10:00:00.000Z' })).toBeUndefined();
    expect(stateOfMeBeforeFreshStart({ freshStartAt: at, stateOfMeMd: '  ' })).toBeUndefined();
    expect(stateOfMeBeforeFreshStart({ stateOfMeMd: 'x' })).toBeUndefined();
  });

  it('leaves out the routine and goal nodes of retired ones and the edges that touch them', () => {
    const web = {
      nodes: [node('a', 'routine', 'r1'), node('b', 'goal', 'g2'), node('c', 'person', 'r1'), node('d', 'routine', 'r2')],
      edges: [edge('a', 'c'), edge('c', 'd'), edge('b', 'd')],
    };
    const out = withoutRetired(web, ['r1', 'g2']);
    expect(out.nodes.map((n) => n.id)).toEqual(['c', 'd']);
    expect(out.edges.map((e) => e.id)).toEqual(['c-d']);
    expect(withoutRetired(web, undefined).nodes).toHaveLength(4);
  });

  it('labels the State of Me with the date, with or without a next step', () => {
    expect(labelStateOfMe('# State of Me\nx', undefined)).toBe('# State of Me\nx');
    expect(labelStateOfMe('# State of Me\nx', '2026-11-20T10:00:00.000Z')).toBe(
      '# State of Me\nx\n\n(Written before they started fresh on Friday, 20 November: it describes the old routines and goals. Read it as history, not as their setup now.)',
    );
    expect(labelStateOfMe('B', '2026-11-20T10:00:00.000Z', 'propose a new one')).toMatch(/not as their setup now, and propose a new one\.\)$/);
  });
});
