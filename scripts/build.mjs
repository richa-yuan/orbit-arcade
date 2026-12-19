import { build } from 'esbuild';
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

await build({
  entryPoints: [resolve(root, 'src/main.js')],
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  minify: true,
  legalComments: 'none',
  outfile: resolve(root, 'dist/app.js'),
  logLevel: 'warning',
});

await build({
  entryPoints: [resolve(root, 'src/style.css')],
  bundle: true,
  minify: true,
  outfile: resolve(root, 'dist/style.css'),
  loader: { '.woff2': 'file' },
  assetNames: 'fonts/[name]-[hash]',
  logLevel: 'warning',
});

const js = statSync(resolve(root, 'dist/app.js')).size;
const css = statSync(resolve(root, 'dist/style.css')).size;
console.log(`Built dist/app.js — ${(js / 1024).toFixed(1)} KB`);
console.log(`Built dist/style.css — ${(css / 1024).toFixed(1)} KB`);
