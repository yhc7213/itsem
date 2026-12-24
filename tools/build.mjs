// Collects only the files the game needs at runtime into dist/, ready to upload to any static host.
// Usage: node tools/build.mjs
import { cpSync, mkdirSync, rmSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const INCLUDE = ['index.html', 'manifest.webmanifest', 'sw.js', 'css', 'js', 'icons'];

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });
for (const name of INCLUDE) cpSync(join(ROOT, name), join(DIST, name), { recursive: true });

let files = 0;
let bytes = 0;
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) walk(p);
    else { files += 1; bytes += s.size; }
  }
})(DIST);
console.log(`dist/ ready: ${files} files, ${(bytes / 1024).toFixed(1)} KB`);
