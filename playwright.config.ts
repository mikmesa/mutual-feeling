// Playwright end-to-end tests (test/e2e/*.spec.ts). Locally and in CI, Playwright builds if needed and
// starts `next start` on the sample data (DEMO_FIXTURE=1: in-memory store seeded from test/fixtures-web,
// previews for a few scheme codes, no network). Set BASE_URL to run the same tests against a deployment.

import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 3777);
const external = Boolean(process.env.BASE_URL);

// Blanked, not deleted: Next.js would otherwise load the real values from .env.
const BLANK = [
  'DATABASE_URL',
  'DATABASE_URL_UNPOOLED',
  'NEWS_API_KEY',
  'NEWS_API_PROVIDER',
  'FINLIGHT_API_KEY',
  'GOOGLE_GEMINI_KEY',
  'GOOGLE_GEMINI_KEY_2',
  'GOOGLE_GEMINI_KEY_3',
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_CHAT_ID',
  'CRON_SECRET',
];

export default defineConfig({
  testDir: 'test/e2e',
  // One worker, files in order: the sample store is shared server state (a fund added in one test is
  // removed again before the next looks at the list).
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: process.env.BASE_URL ?? `http://127.0.0.1:${PORT}`,
    testIdAttribute: 'data-testid',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1400, height: 1000 } } },
  ],
  ...(external
    ? {}
    : {
        webServer: {
          command: `npx tsx scripts/ensure-build.ts && npx next start -p ${PORT}`,
          url: `http://127.0.0.1:${PORT}/api/health`,
          reuseExistingServer: false,
          timeout: 300_000,
          env: {
            ...Object.fromEntries(BLANK.map((k) => [k, ''])),
            DEMO_FIXTURE: '1',
          },
        },
      }),
});
