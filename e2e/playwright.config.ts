import { defineConfig, devices } from '@playwright/test';
import { apiEnv, nextEnv, PORTS, URLS } from './env.mjs';

/**
 * End-to-end tests against production builds (see e2e/README.md). By default the browser is the
 * installed Microsoft Edge, so nothing is downloaded; set E2E_BROWSER=chromium in CI after
 * `pnpm exec playwright install chromium`.
 */
const channel = process.env.E2E_BROWSER === 'chromium' ? undefined : 'msedge';
const next = (app: 'site' | 'learn' | 'admin') => ({
  command: `pnpm --filter @codeforge/${app} exec next start --port ${PORTS[app]}`,
  cwd: '..',
  url: `${URLS[app]}/${app === 'admin' ? 'login' : app === 'learn' ? 'login' : ''}`,
  env: { ...nextEnv, NODE_ENV: 'production' },
  reuseExistingServer: false,
  timeout: 120_000,
});

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 180_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  outputDir: 'test-results',
  use: {
    ...devices['Desktop Chrome'],
    channel,
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'node dist/main.js',
      cwd: '../services/api',
      url: `${URLS.api}/health`,
      env: apiEnv,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    next('site'),
    next('learn'),
    next('admin'),
  ],
});
