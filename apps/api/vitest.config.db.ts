import { defineConfig } from 'vitest/config';

/**
 * Database tests: run against a real, migrated Postgres (the CI service, or your own).
 * Needs DATABASE_URL; run `pnpm --filter api db:deploy` first.
 */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.db-spec.ts'],
    // Database tests share one database, so run files one at a time.
    fileParallelism: false,
    env: { NODE_ENV: 'test' },
  },
});
