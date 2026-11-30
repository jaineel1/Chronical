/** Finding the routine, person, skill or quest a spoken name means. Pure. */

export type Match<T> = { kind: 'one'; item: T } | { kind: 'many'; names: string[] } | { kind: 'none' };

/** Lower case, letters and digits only (any script), single spaces. */
export function plainName(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when every word of `part` is a whole word of `whole`. */
function wordsWithin(part: readonly string[], whole: ReadonlySet<string>): boolean {
  return part.length > 0 && part.every((t) => whole.has(t));
}

/**
 * The item `wanted` names: an exact name first, then a name whose words contain all of its words (or
 * the other way round, so "the gym" finds "Gym"), then the one that shares the most words. Words are
 * whole: "Raj" never finds "Rajan". Two equally good candidates are reported as `many`, sorted by
 * name, so the caller can ask instead of guessing.
 */
export function matchName<T>(items: readonly T[], nameOf: (item: T) => string, wanted: string): Match<T> {
  const w = plainName(wanted);
  if (!w) return { kind: 'none' };
  const named = items.map((item) => ({ item, name: nameOf(item), plain: plainName(nameOf(item)) })).filter((x) => x.plain);
  const pick = (found: typeof named): Match<T> | undefined => {
    if (found.length === 1) return { kind: 'one', item: found[0]!.item };
    if (found.length > 1) return { kind: 'many', names: found.map((f) => f.name).sort((a, b) => a.localeCompare(b)) };
    return undefined;
  };

  const exact = pick(named.filter((x) => x.plain === w));
  if (exact) return exact;
  const wantedWords = w.split(' ');
  const wantedSet = new Set(wantedWords);
  const inside = pick(
    named.filter((x) => {
      const own = x.plain.split(' ');
      return wordsWithin(wantedWords, new Set(own)) || wordsWithin(own, wantedSet);
    }),
  );
  if (inside) return inside;

  const words = new Set(w.split(' ').filter((t) => t.length > 2 || /\p{N}/u.test(t)));
  const scored = named
    .map((x) => ({ x, score: x.plain.split(' ').filter((t) => words.has(t)).length }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return { kind: 'none' };
  const best = scored.filter((s) => s.score === scored[0]!.score);
  return pick(best.map((s) => s.x)) ?? { kind: 'none' };
}
