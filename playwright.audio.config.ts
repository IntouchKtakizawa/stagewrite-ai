import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.AUDIO_PORT ?? 4531);

/**
 * Sound checks. They run the source modules inside a real, headless browser and measure the samples
 * that come out, so they need the development server and not the production build.
 */
export default defineConfig({
  testDir: 'tests/audio',
  // One folder for each port, so that runs beside each other do not clear away each other's files.
  outputDir: `test-results/${PORT}`,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  workers: 3,
  timeout: 120_000,
  reporter: [['list']],
  // A browser that was here before: everything is shown, also what a first visit in Simple leaves out.
  use: { storageState: { cookies: [], origins: [{ origin: `http://localhost:${PORT}`, localStorage: [{ name: 'sw3:workspace', value: '{}' }] }] }, ...devices['Desktop Chrome'], headless: true, channel: 'chrome', baseURL: `http://localhost:${PORT}/`, launchOptions: { args: ['--disable-audio-output', '--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } },
  webServer: { command: `npx vite --port ${PORT} --strictPort --open false`, url: `http://localhost:${PORT}/`, reuseExistingServer: !process.env.CI },
});
