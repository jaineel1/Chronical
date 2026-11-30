import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { Markdown, parseBlocks, parseInline } from './markdown';

describe('parseBlocks', () => {
  it('splits paragraphs, lists and headings', () => {
    const blocks = parseBlocks('## Today\nSleep is in.\nGym too.\n\n- one\n- two\n\n3. three\n4) four\n\nEnd.');
    expect(blocks).toEqual([
      { kind: 'h', level: 3, text: 'Today' },
      { kind: 'p', lines: ['Sleep is in.', 'Gym too.'] },
      { kind: 'ul', items: ['one', 'two'] },
      { kind: 'ol', items: ['three', 'four'], start: 3 },
      { kind: 'p', lines: ['End.'] },
    ]);
  });

  it('keeps an indented continuation with its list item, and small headings small', () => {
    expect(parseBlocks('- a long\n  item\n#### Note')).toEqual([
      { kind: 'ul', items: ['a long item'] },
      { kind: 'h', level: 4, text: 'Note' },
    ]);
  });
});

describe('parseInline', () => {
  it('reads bold, italics and code, and leaves the rest as text', () => {
    expect(parseInline('a **b** _c_ `d*e*` *f*').map((s) => [s.kind, s.text])).toEqual([
      ['text', 'a '],
      ['b', 'b'],
      ['text', ' '],
      ['i', 'c'],
      ['text', ' '],
      ['code', 'd*e*'],
      ['text', ' '],
      ['i', 'f'],
    ]);
  });

  it('leaves unfinished marks and snake_case alone', () => {
    expect(parseInline('half **written')).toEqual([{ kind: 'text', text: 'half **written' }]);
    expect(parseInline('sleep_hours is 7 * 2')).toEqual([{ kind: 'text', text: 'sleep_hours is 7 * 2' }]);
  });
});

describe('Markdown', () => {
  it('renders elements, never raw HTML', () => {
    const { container } = render(<Markdown text={'**Bold** and *soft*\n\n- <img src=x onerror=alert(1)>\n- `<b>`'} />);
    expect(container.querySelector('strong')?.textContent).toBe('Bold');
    expect(container.querySelector('em')?.textContent).toBe('soft');
    expect(container.querySelectorAll('li')).toHaveLength(2);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('li')?.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(container.querySelector('code')?.textContent).toBe('<b>');
  });

  it('keeps line breaks inside a paragraph', () => {
    const { container } = render(<Markdown text={'one\ntwo'} />);
    expect(container.querySelectorAll('br')).toHaveLength(1);
  });
});
