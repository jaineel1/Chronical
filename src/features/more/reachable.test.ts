import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { placeOf, places, screenOf } from '@/app/places';
import { moreGroups } from './moreList';

/** The route files and where their routes are mounted. Add a file here when a screen grows its own routes. */
const ROUTE_FILES: { file: string; base: string }[] = [
  { file: 'src/app/App.tsx', base: '' },
  { file: 'src/features/vault/VaultScreen.tsx', base: '/vault' },
  { file: 'src/features/editors/EditorsRoutes.tsx', base: '/edit' },
  { file: 'src/features/cards/CardsScreen.tsx', base: '/cards' },
  { file: 'src/features/trackers/TrackersScreen.tsx', base: '/trackers' },
  { file: 'src/features/notebook/NotebookScreen.tsx', base: '/notebook' },
];

/** Screens of the claude.ai build only: elsewhere they send the player on to More. */
const HOSTED_ONLY = new Set(['/siri', '/calendar', '/speed']);
HOSTED_ONLY.add('/voicecheck');
HOSTED_ONLY.add('/backup-drive');

/** Two paths for one screen: `/sync` is the Vault's sync, outside the onboarding guard. */
const SAME_SCREEN: Record<string, string> = { '/vault/sync': '/sync' };

/**
 * Every screen the app routes to inside the shell, read from the route table: static paths only (a
 * `:param` or a `new` form is reached from its list), the onboarding left out (it is outside the shell).
 */
function routePaths(): string[] {
  const out = new Set<string>();
  for (const { file, base } of ROUTE_FILES) {
    const src = readFileSync(resolve(process.cwd(), file), 'utf8');
    if (base) out.add(base);
    for (const m of src.matchAll(/<Route\s+(index\b|path="([^"]*)")/g)) {
      if (m[1] === 'index') continue;
      const raw = (m[2] ?? '').replace(/\/\*$/, '');
      if (!raw || raw === '*' || raw.includes(':') || /(^|\/)new$/.test(raw)) continue;
      const path = `${base}/${raw.replace(/^\//, '')}`;
      if (path.startsWith('/onboarding')) continue;
      out.add(path);
    }
  }
  out.add('/');
  return [...out].sort();
}

function linked(hosted: boolean): Set<string> {
  const to = new Set<string>();
  for (const p of places(hosted)) {
    to.add(p.to);
    for (const s of p.screens) to.add(s.to);
  }
  for (const g of moreGroups(hosted)) for (const it of g.items) if (!it.state) to.add(it.to.split('?')[0]!);
  return to;
}

describe('every route is reachable', () => {
  it('reads a route table of a sensible size', () => {
    const paths = routePaths();
    expect(paths).toContain('/vault/settings');
    expect(paths).toContain('/edit/routines');
    expect(paths).toContain('/cards/review');
    expect(paths.length).toBeGreaterThan(30);
  });

  for (const hosted of [true, false]) {
    it(`from the navigation, a place's row or More (${hosted ? 'claude.ai build' : 'standalone'})`, () => {
      const to = linked(hosted);
      const lost = routePaths().filter((path) => {
        const p = SAME_SCREEN[path] ?? path;
        if (to.has(p)) return false;
        if (!hosted && HOSTED_ONLY.has(p)) return false;
        // Home's other path, and deep screens of a place: their row leads to the list that opens them.
        if (placeOf(p, hosted) === 'home') return false;
        if (screenOf(p, hosted)) return false;
        return true;
      });
      expect(lost, 'Link these from a place or from More (src/features/more/moreList.ts)').toEqual([]);
    });
  }

  it('links only to paths the app routes', () => {
    const paths = new Set(routePaths());
    for (const p of linked(true)) expect(paths.has(p) || paths.has(Object.keys(SAME_SCREEN).find((k) => SAME_SCREEN[k] === p) ?? ''), p).toBe(true);
  });
});

describe('the Drive backup row', () => {
  it('sits under Backups in the claude.ai build only, with its reminder', () => {
    const data = (hosted: boolean, note?: string) => moreGroups(hosted, { driveBackup: note }).find((g) => g.title === 'Your data')!.items;
    expect(data(false).some((i) => i.to === '/backup-drive')).toBe(false);
    const items = data(true, 'Backup is 9 days old');
    const at = items.findIndex((i) => i.to === '/vault/data');
    expect(items[at + 1]).toMatchObject({ label: 'Copy to Google Drive', to: '/backup-drive', alert: 'Backup is 9 days old' });
    expect(data(true)[at + 1]!.alert).toBeUndefined();
  });
});
