// Puts the web game into www/ for Capacitor and bundles the app-only script next to it.
// Usage: node build.mjs   (then: npx cap sync android)
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { build } from 'esbuild';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const WWW = join(HERE, 'www');
// sw.js is left out: the app already carries its files, and a second cache would only serve old ones.
const INCLUDE = ['index.html', 'privacy.html', 'manifest.webmanifest', 'css', 'js', 'icons'];

rmSync(WWW, { recursive: true, force: true });
mkdirSync(WWW, { recursive: true });
for (const name of INCLUDE) cpSync(join(ROOT, name), join(WWW, name), { recursive: true });

await build({
  entryPoints: [join(HERE, 'src', 'native.js')],
  outfile: join(WWW, 'native.js'),
  bundle: true,
  format: 'iife',
  target: 'es2020',
  minify: true,
  legalComments: 'none',
});

const page = join(WWW, 'index.html');
const html = readFileSync(page, 'utf8');
const mark = '<script type="module" src="js/app.js"></script>';
if (!html.includes(mark)) throw new Error('index.html: the game script tag was not found');
writeFileSync(page, html.replace(mark, `<script src="native.js"></script>\n${mark}`));
console.log('www/ ready');
