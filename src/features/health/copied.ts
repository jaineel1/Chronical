/**
 * What the Shortcut copied, as a Health line. A full "health ..." line passes through; a bare count
 * ("4084", "4084 / 0", "The steps are 4084") becomes a steps line. Undefined when there is no number.
 */
export function copiedToHealthLine(text: string | undefined): string | undefined {
  const t = (text ?? '').trim();
  if (!t) return undefined;
  if (/^health\b/i.test(t)) return t;
  const flat = t.replace(/\r?\n/g, ' / ').replace(/(\d),(\d{3})(?!\d)/g, '$1$2');
  const m = flat.match(/\d[\d\s/.,]*$/);
  if (!m || flat.length > 80) return undefined;
  return `health steps=${m[0].trim().replace(/[/,\s]+$/, '')}`;
}
