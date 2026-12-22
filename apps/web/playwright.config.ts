import { defineConfig, devices } from '@playwright/test';

/*
 * End-to-end tests against the real web app, API and Postgres, all started here on their own
 * ports. The simulation clock is fixed at a Friday morning in Lagos, so every run sees the same day.
 */
const WEB_PORT = 3100;
const API_PORT = 3101;
export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const API_URL = `http://localhost:${API_PORT}`;

/** The run starts by resetting the demo data, so it must never point at a shared database. */
const databaseUrl =
  process.env.E2E_DATABASE_URL ?? 'postgresql://skyops:skyops@localhost:5432/skyops_e2e';
if (!['localhost', '127.0.0.1'].includes(new URL(databaseUrl).hostname)) {
  throw new Error('E2E_DATABASE_URL must be a local database: the tests wipe its demo data.');
}

const build = (app: string) => `pnpm --dir ../.. exec turbo run build --filter=${app}`;

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  // The journeys share one airline (one clock, one day of flights), so they run in turn.
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['github'], ['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: WEB_URL,
    actionTimeout: 15_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: `${build('api')} && pnpm --filter api db:deploy && pnpm --filter api start`,
      url: `${API_URL}/ready`,
      timeout: 120_000,
      env: {
        DATABASE_URL: databaseUrl,
        DIRECT_URL: databaseUrl,
        PORT: String(API_PORT),
        WEB_ORIGIN: WEB_URL,
        // Not a secret: these only sign tokens for this throwaway run.
        JWT_ACCESS_SECRET: 'e2e-access-secret',
        JWT_REFRESH_SECRET: 'e2e-refresh-secret',
        CLOCK_MODE: 'sim',
        SIM_START: '2027-01-15T05:00:00Z',
        SIM_SPEED: '1',
        DEMO_RESET: 'off',
        OPS_FEED: 'replay',
      },
    },
    {
      // The API's address is baked into the web build, so build it for this one.
      command: `${build('web')} && pnpm start --port ${WEB_PORT}`,
      url: WEB_URL,
      timeout: 240_000,
      env: { NEXT_PUBLIC_API_URL: API_URL },
    },
  ],
});
