// MapLibre runs its tile worker from a separate file that the Next.js bundler does not emit.
// Copy it into public/ before dev and build; the map points MapLibre at it (setWorkerUrl).
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const pkg = dirname(require.resolve('maplibre-gl/package.json'));
const out = resolve(import.meta.dirname, '../public/maplibre');
mkdirSync(out, { recursive: true });
copyFileSync(resolve(pkg, 'dist/maplibre-gl-worker.mjs'), resolve(out, 'maplibre-gl-worker.mjs'));
