import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.REALISM_PORT ?? process.env.AUDIO_PORT ?? 4612);

/**
 * Writes the phrases of tests/realism as WAV files, to listen to and to measure. It is a tool and not a check
 * of the app, so none of the other suites run it:
 * REALISM_OUT=<folder> npx playwright test -c playwright.realism.config.ts
 */
export default defineConfig({
  testDir: 'tests/realism',
  outputDir: `test-results/realism-${PORT}`,
  forbidOnly: !!process.env.CI,
  workers: 1,
  timeout: 20 * 60_000,
  reporter: [['list']],
  use: { storageState: { cookies: [], origins: [{ origin: `http://localhost:${PORT}`, localStorage: [{ name: 'sw3:workspace', value: '{}' }] }] }, ...devices['Desktop Chrome'], headless: true, channel: 'chrome', baseURL: `http://localhost:${PORT}/`, launchOptions: { args: ['--disable-audio-output', '--autoplay-policy=no-user-gesture-required'] } },
  // Never a server that is already there: it could be another version of the app, and the files would be of that one.
  webServer: { command: `npx vite --port ${PORT} --strictPort --open false`, url: `http://localhost:${PORT}/`, reuseExistingServer: false },
});
