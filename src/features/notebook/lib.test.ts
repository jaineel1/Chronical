import { describe, expect, it } from 'vitest';
import { cells, splitTables } from './lib';

describe('splitTables', () => {
  it('finds a table between text and keeps the text around it', () => {
    const body = '## Leads\n\n| Lead | Stage |\n| --- | :---: |\n| Cafe | Cold |\n| Gym | Sent |\nCall them on Thursday.';
    expect(splitTables(body)).toEqual([
      { kind: 'text', text: '## Leads\n' },
      { kind: 'table', head: ['Lead', 'Stage'], rows: [['Cafe', 'Cold'], ['Gym', 'Sent']] },
      { kind: 'text', text: 'Call them on Thursday.' },
    ]);
  });

  it('leaves pipes without a rule line as text', () => {
    expect(splitTables('| a | b |\n| c | d |')).toEqual([{ kind: 'text', text: '| a | b |\n| c | d |' }]);
    expect(cells('| a |  | c |')).toEqual(['a', '', 'c']);
  });
});
