// Prepares the claude.ai artifact build: copies what the artifact needs from dist/ into
// dist-artifact/site/ and nothing else. The host serves the page itself, so the web manifest, the
// service worker helper and the crossorigin attributes go, and only the woff2 fonts and two icons stay.
// Run after `npm run build`: node scripts/artifact-site.mjs (or `npm run artifact`, which does both).
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'dist');
const out = join(root, 'dist-artifact', 'site');

if (!existsSync(join(src, 'index.html'))) {
  console.error('dist/index.html is missing. Run `npm run build` first (or `npm run artifact`, which builds).');
  process.exit(1);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'icons'), { recursive: true });

let html = readFileSync(join(src, 'index.html'), 'utf8');
html = html.replace(/^<!doctype html>/i, '<!DOCTYPE html>');
html = html.replace(/, viewport-fit=cover/g, '');
html = html.replace(/[ \t]*<link rel="manifest"[^>]*>\r?\n?/g, '');
html = html.replace(/ crossorigin(?:="[^"]*")?/g, '');
if (!html.startsWith('<!DOCTYPE html>')) {
  console.error('dist/index.html does not start with a doctype.');
  process.exit(1);
}
writeFileSync(join(out, 'index.html'), html);

cpSync(join(src, 'assets'), join(out, 'assets'), {
  recursive: true,
  filter: (path) => {
    const name = path.split(/[\\/]/).pop() ?? '';
    return !name.startsWith('workbox-window') && !name.endsWith('.woff');
  },
});
for (const name of ['icon.svg', 'icon-192.png']) copyFileSync(join(src, 'icons', name), join(out, 'icons', name));

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const files = walk(out);
const bytes = files.reduce((n, p) => n + statSync(p).size, 0);
console.log(`${relative(root, out)}: ${files.length} files, ${(bytes / 1024).toFixed(1)} KiB`);
