import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.PORT ?? 4519);

/** Runs against the production build, always headless. Run `npm run build` first. */
export default defineConfig({
  testDir: 'tests/e2e',
  // One folder for each port, so that runs beside each other do not clear away each other's files.
  outputDir: `test-results/${PORT}`,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  workers: 3,
  timeout: 30_000,
  expect: { timeout: 6_000 },
  reporter: [['list']],
  // Nobody hears these runs, and a real output for every page keeps the sound service of the computer busy.
  use: { headless: true, launchOptions: { args: ['--disable-audio-output'] }, channel: 'chrome', baseURL: `http://localhost:${PORT}/`, screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 1440, height: 900 } }, testIgnore: /mobile/ },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel: 'chrome' }, testMatch: /mobile/ },
  ],
  webServer: { command: `node scripts/serve-dist.mjs ${PORT}`, url: `http://localhost:${PORT}/`, reuseExistingServer: !process.env.CI },
});
