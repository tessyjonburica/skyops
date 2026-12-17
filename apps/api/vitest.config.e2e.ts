import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // e2e tests never touch a real database; Prisma connects lazily, so a dummy URL is enough.
    env: {
      NODE_ENV: 'test',
      JOBS: 'off',
      DATABASE_URL: 'postgresql://test:test@localhost:5432/skyops_test',
      CLOCK_MODE: 'sim',
      SIM_START: '2027-01-15T05:00:00Z',
      SIM_SPEED: '1',
    },
  },
});
