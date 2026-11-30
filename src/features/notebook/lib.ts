/** Reading a page's body for the screen: tables told apart from the rest. Pure. */

export type BodyPart = { kind: 'text'; text: string } | { kind: 'table'; head: string[]; rows: string[][] };

const ROW = /^\s*\|.*\|\s*$/;
const RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

/** The cells of one table line: "| a | b |" is ["a", "b"]. */
export function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

/**
 * The body cut into runs of text and markdown tables (a header line, a rule line, then rows). A
 * table without its rule line stays text, so nothing is lost.
 */
export function splitTables(body: string): BodyPart[] {
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  const out: BodyPart[] = [];
  let text: string[] = [];
  const flush = () => {
    if (text.join('').trim()) out.push({ kind: 'text', text: text.join('\n') });
    text = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const next = lines[i + 1];
    if (ROW.test(line) && next !== undefined && RULE.test(next)) {
      flush();
      const head = cells(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && ROW.test(lines[i]!)) rows.push(cells(lines[i++]!));
      i -= 1;
      out.push({ kind: 'table', head, rows });
      continue;
    }
    text.push(line);
  }
  flush();
  return out;
}
