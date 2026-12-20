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

// Cabinet 02 — NEON PINBALL (embedded as a self-contained Three.js page).
await build({
  entryPoints: [resolve(root, 'pinball/src/game.js')],
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  minify: true,
  legalComments: 'none',
  outfile: resolve(root, 'pinball/dist/game.js'),
  logLevel: 'warning',
});
const pinballJs = statSync(resolve(root, 'pinball/dist/game.js')).size;
console.log(`Built pinball/dist/game.js — ${(pinballJs / 1024).toFixed(1)} KB`);

// Cabinet 03 — SKY STACK (embedded as a self-contained Three.js page).
await build({
  entryPoints: [resolve(root, 'stack/src/game.js')],
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  minify: true,
  legalComments: 'none',
  outfile: resolve(root, 'stack/dist/game.js'),
  logLevel: 'warning',
});
const stackJs = statSync(resolve(root, 'stack/dist/game.js')).size;
console.log(`Built stack/dist/game.js — ${(stackJs / 1024).toFixed(1)} KB`);

// Cabinet 04 — HYPER GATE (embedded as a self-contained Three.js page).
await build({
  entryPoints: [resolve(root, 'gate/src/game.js')],
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  minify: true,
  legalComments: 'none',
  outfile: resolve(root, 'gate/dist/game.js'),
  logLevel: 'warning',
});
const gateJs = statSync(resolve(root, 'gate/dist/game.js')).size;
console.log(`Built gate/dist/game.js — ${(gateJs / 1024).toFixed(1)} KB`);

// Cabinet 05 — LUNA LANDER (embedded as a self-contained Three.js page).
await build({
  entryPoints: [resolve(root, 'lander/src/game.js')],
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  minify: true,
  legalComments: 'none',
  outfile: resolve(root, 'lander/dist/game.js'),
  logLevel: 'warning',
});
const landerJs = statSync(resolve(root, 'lander/dist/game.js')).size;
console.log(`Built lander/dist/game.js — ${(landerJs / 1024).toFixed(1)} KB`);
