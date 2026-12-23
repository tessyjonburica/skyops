// Packs the compiled API and its libraries into one file, dist/server.mjs. Node then opens one
// file at start-up instead of thousands, which halves the wake-up work on Render's free CPU.
// Runs on nest's output, not on src/, because esbuild doesn't emit decorator metadata.
import { build } from 'esbuild';

await build({
  entryPoints: ['dist/main.js'],
  outfile: 'dist/server.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  keepNames: true,
  // CommonJS libraries inside an ES module still expect `require`.
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
  external: [
    // Serves its own files from disk (the /docs page).
    'swagger-ui-dist',
    // Optional Nest extras we don't install; Nest copes when they are missing.
    '@fastify/static',
    '@nestjs/microservices',
    'class-transformer',
    'class-validator',
  ],
  logLevel: 'warning',
});
