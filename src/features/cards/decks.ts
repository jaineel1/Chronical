/** Finding the deck a spoken name means. Pure. */
import { matchName, plainName, type Match } from '@/features/console/match';

/** First letters of each word: "Operating systems" -> "os", "Computer networks unit 2" -> "cnu2". */
function initials(name: string): string {
  return plainName(name)
    .split(' ')
    .filter(Boolean)
    .map((w) => (/^\p{N}+$/u.test(w) ? w : w[0]))
    .join('');
}

/**
 * The deck `wanted` names: the same name (any case), then a name whose words hold all of the other's
 * words ("OS unit 2" and "unit 2"), then the initials ("OS" for "Operating systems"). Never a deck that
 * only shares a word ("Computer networks" is not "Computer graphics"). Two equally good are `many`.
 */
export function findDeck(decks: readonly string[], wanted: string): Match<string> {
  const w = plainName(wanted);
  if (!w) return { kind: 'none' };
  const exact = decks.filter((d) => plainName(d) === w);
  if (exact.length === 1) return { kind: 'one', item: exact[0]! };
  const words = w.split(' ');
  const set = new Set(words);
  const near = decks.filter((d) => {
    const own = plainName(d).split(' ').filter(Boolean);
    const ownSet = new Set(own);
    return (own.length > 0 && own.every((t) => set.has(t))) || words.every((t) => ownSet.has(t));
  });
  if (near.length) return matchName(near, (d) => d, wanted);
  const compact = w.replace(/\s+/g, '');
  if (compact.length < 2) return { kind: 'none' };
  const byInitials = decks.filter((d) => plainName(d).includes(' ') && initials(d) === compact);
  if (byInitials.length === 1) return { kind: 'one', item: byInitials[0]! };
  if (byInitials.length > 1) return { kind: 'many', names: [...byInitials].sort((a, b) => a.localeCompare(b)) };
  return { kind: 'none' };
}
