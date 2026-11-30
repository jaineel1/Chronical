/** What a Health line did, in one plain sentence for the talk. */
export function healthFiledText(kept: readonly string[], refused: readonly string[]): string {
  const k = kept.length ? `Filed from Health: ${kept.join(', ')}.` : 'Nothing new from Health.';
  return refused.length ? `${k} Left out: ${refused.join(', ')}.` : k;
}
