import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

describe('file names', () => {
  // Windows and macOS do not tell Orb.tsx from orb.ts: an import of './Orb' finds orb.ts first, the
  // component comes back undefined, and the Windows and iPhone builds stop at their tests. Linux
  // never notices, so this test does.
  it('no two source files differ only by letter case or extension', () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const file of [...walk('src'), ...walk('e2e')].map((f) => f.replace(/\\/g, '/'))) {
      if (!/\.(ts|tsx|mts|js|jsx|mjs)$/.test(file) || /\.(test|spec)\.[a-z]+$/.test(file) || file.includes('/output/')) continue;
      const key = file.replace(/\.[a-z]+$/, '').toLowerCase();
      const other = seen.get(key);
      if (other && other !== file) clashes.push(`${other} and ${file}`);
      seen.set(key, file);
    }
    expect(clashes).toEqual([]);
  });
});
