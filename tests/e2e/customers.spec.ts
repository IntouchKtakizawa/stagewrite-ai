// What simulated customers stumbled over in the review of version 5.
import { expect, test } from '@playwright/test';
import { openStudio } from './studio';

test('after a dialog, Space plays the song and leaves the button alone that was clicked before', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'mixer' });
  const mute = page.locator('.arr-head').getByRole('button', { name: 'Mute Bass' }), stop = page.getByRole('button', { name: /^(Stop|Pause)/ }).first();
  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ControlOrMeta+e');
  await expect(page.locator('dialog[open]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.keyboard.press('Space');
  await expect(stop).toBeVisible();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Space');
  // Reached with the keyboard, a button keeps Space for itself.
  await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
  await expect(mute).toBeFocused();
  await page.keyboard.press('Space');
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
});

test('the tuner listens to the input that was chosen for recording, and names it', async ({ browser }) => {
  const own = await browser.browserType().launch({ channel: 'chrome', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--disable-audio-output'] });
  try {
    const page = await (await own.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['microphone'], baseURL: test.info().project.use.baseURL })).newPage();
    await openStudio(page, { mode: 'studio', editor: 'mixer' });
    const second = await page.evaluate(async () => { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop()); return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default').at(-1)!; });
    await page.evaluate((device) => localStorage.setItem('sw4:input', JSON.stringify({ device })), second.deviceId);
    await page.reload();
    await page.locator('.topbar').getByRole('button', { name: 'Tuner' }).click();
    await page.getByRole('button', { name: 'Start tuner' }).click();
    await expect(page.getByText(`Listening to ${second.label}`)).toBeVisible();
    await page.getByRole('button', { name: 'Choose another input' }).click();
    await expect(page.getByRole('dialog', { name: 'Recording' })).toBeVisible();
  } finally { await own.close(); }
});
