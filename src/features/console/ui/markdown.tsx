/**
 * A small, safe markdown renderer for Claude's replies: paragraphs, bold, italics, inline code,
 * bulleted and numbered lists, and short headings. It builds React nodes from the text (never HTML
 * strings), so nothing in a reply can become markup. Anything it does not know stays as plain text,
 * which also keeps half-written answers readable while they stream in.
 */
import type { ReactNode } from 'react';

export type Block =
  { kind: 'p'; lines: string[] } | { kind: 'h'; level: 3 | 4; text: string } | { kind: 'ul'; items: string[] } | { kind: 'ol'; items: string[]; start: number };

const BULLET = /^\s{0,3}[-*•+]\s+(.*)$/;
const NUMBERED = /^\s{0,3}(\d{1,3})[.)]\s+(.*)$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;

/** The reply as blocks. Pure. */
export function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: 'p', lines: para });
    para = [];
  };
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      flush();
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      flush();
      blocks.push({ kind: 'h', level: h[1]!.length <= 2 ? 3 : 4, text: h[2]! });
      continue;
    }
    const b = BULLET.exec(line);
    if (b) {
      flush();
      const last = blocks[blocks.length - 1];
      if (last?.kind === 'ul') last.items.push(b[1]!);
      else blocks.push({ kind: 'ul', items: [b[1]!] });
      continue;
    }
    const n = NUMBERED.exec(line);
    if (n) {
      flush();
      const last = blocks[blocks.length - 1];
      if (last?.kind === 'ol') last.items.push(n[2]!);
      else blocks.push({ kind: 'ol', items: [n[2]!], start: Number(n[1]) || 1 });
      continue;
    }
    // A line under a list item that is indented belongs to that item.
    const last = blocks[blocks.length - 1];
    if (!para.length && /^\s{2,}/.test(raw) && (last?.kind === 'ul' || last?.kind === 'ol')) {
      last.items[last.items.length - 1] += ` ${line.trim()}`;
      continue;
    }
    para.push(line.trim());
  }
  flush();
  return blocks;
}

type Span = {
  kind: 'text' | 'b' | 'i' | 'code';
  text: string;
  children?: Span[];
};

/** Inline marks: `code` first (nothing inside it is read), then **bold** / __bold__, then *italic* / _italic_. */
export function parseInline(text: string): Span[] {
  const out: Span[] = [];
  let rest = text;
  const re = /`([^`\n]+)`|\*\*(?=\S)([\s\S]*?\S)\*\*|__(?=\S)([\s\S]*?\S)__|\*(?=[^\s*])([^*\n]*?[^\s*])\*|(?<![\w])_(?=[^\s_])([^_\n]*?[^\s_])_(?![\w])/;
  while (rest) {
    const m = re.exec(rest);
    if (!m) {
      out.push({ kind: 'text', text: rest });
      break;
    }
    if (m.index > 0) out.push({ kind: 'text', text: rest.slice(0, m.index) });
    if (m[1] !== undefined) out.push({ kind: 'code', text: m[1] });
    else if (m[2] !== undefined || m[3] !== undefined) {
      const inner = (m[2] ?? m[3])!;
      out.push({ kind: 'b', text: inner, children: parseInline(inner) });
    } else {
      const inner = (m[4] ?? m[5])!;
      out.push({ kind: 'i', text: inner, children: parseInline(inner) });
    }
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

function renderSpans(spans: Span[], key: string): ReactNode[] {
  return spans.map((s, i) => {
    const k = `${key}.${i}`;
    switch (s.kind) {
      case 'code':
        return <code key={k}>{s.text}</code>;
      case 'b':
        return <strong key={k}>{renderSpans(s.children ?? [], k)}</strong>;
      case 'i':
        return <em key={k}>{renderSpans(s.children ?? [], k)}</em>;
      default:
        return s.text;
    }
  });
}

function inline(text: string, key: string): ReactNode[] {
  return renderSpans(parseInline(text), key);
}

/** Claude's reply as React nodes, in a `.md` block. */
export function Markdown({ text, className = '' }: { text: string; className?: string }) {
  const blocks = parseBlocks(text);
  return (
    <div className={`md ${className}`}>
      {blocks.map((b, i) => {
        const k = String(i);
        switch (b.kind) {
          case 'h':
            return b.level === 3 ? <h3 key={k}>{inline(b.text, k)}</h3> : <h4 key={k}>{inline(b.text, k)}</h4>;
          case 'ul':
            return (
              <ul key={k}>
                {b.items.map((item, j) => (
                  <li key={j}>{inline(item, `${k}.${j}`)}</li>
                ))}
              </ul>
            );
          case 'ol':
            return (
              <ol key={k} start={b.start === 1 ? undefined : b.start}>
                {b.items.map((item, j) => (
                  <li key={j}>{inline(item, `${k}.${j}`)}</li>
                ))}
              </ol>
            );
          default:
            return <p key={k}>{b.lines.flatMap((line, j) => (j ? [<br key={`br${j}`} />, ...inline(line, `${k}.${j}`)] : inline(line, `${k}.${j}`)))}</p>;
        }
      })}
    </div>
  );
}
