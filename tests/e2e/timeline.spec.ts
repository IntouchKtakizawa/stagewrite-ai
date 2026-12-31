// Recordings on the timeline, through the interface of the built app: importing, editing, recording, undo and reopening.
import { expect, test, type Page } from '@playwright/test';

test.use({ launchOptions: { args: ['--disable-audio-output', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] }, permissions: ['microphone'] });

/** A 16-bit mono WAV of a tone. */
function tone(seconds: number, hz: number): Buffer {
  const rate = 44100, n = Math.round(seconds * rate), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 12000), 44 + i * 2);
  return b;
}
const wav = (name: string, seconds: number, hz: number) => ({ name, mimeType: 'audio/wav', buffer: tone(seconds, hz) });
async function importFiles(page: Page, files: ReturnType<typeof wav>[]) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add track' }).first().click();
  await page.getByRole('menuitem', { name: 'Audio from files…' }).click();
  await (await chooser).setFiles(files);
}
const clips = (page: Page) => page.locator('.arr-clip');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { if (!sessionStorage.getItem('begun')) { sessionStorage.setItem('begun', '1'); localStorage.setItem('sw3:workspace', JSON.stringify({ mode: 'studio', split: 0.6, editor: 'mixer' })); } });
  await page.goto('/');
  await expect(page.getByTestId('arrange-scroll')).toBeVisible();
});

test('several files become tracks with waveforms, and are there again after a reload', async ({ page }) => {
  await importFiles(page, [wav('drums.wav', 3, 110), wav('bass.wav', 2, 220)]);
  await expect(clips(page)).toHaveCount(2);
  await expect(page.locator('.arr-clip path')).toHaveCount(2);
  await expect(page.locator('.arr-head[aria-label="drums"]')).toBeVisible();
  await expect(page.locator('.arr-head[aria-label="bass"]')).toBeVisible();
  await page.waitForTimeout(1200);
  await page.reload();
  await expect(clips(page)).toHaveCount(2);
  await expect(page.locator('.arr-clip path')).toHaveCount(2);
});

test('a file that is not sound is refused with a reason', async ({ page }) => {
  await importFiles(page, [{ name: 'notes.wav', mimeType: 'audio/wav', buffer: Buffer.from('this is not audio at all') }]);
  await expect(page.getByText(/Not imported\. notes\.wav/)).toBeVisible();
  await expect(clips(page)).toHaveCount(0);
});

test('moving, trimming, duplicating and deleting each take one undo', async ({ page }) => {
  await importFiles(page, [wav('take.wav', 4, 220)]);
  const c = clips(page).first();
  await expect(c).toBeVisible();
  const box = async () => (await c.boundingBox())!;
  const a = await box();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down(); await page.mouse.move(a.x + a.width / 2 + 60, a.y + a.height / 2, { steps: 4 }); await page.mouse.move(a.x + a.width / 2 + 130, a.y + a.height / 2, { steps: 4 }); await page.mouse.up();
  const moved = await box();
  expect(moved.x).toBeGreaterThan(a.x + 40);
  expect(Math.abs(moved.width - a.width)).toBeLessThan(2);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => Math.round((await box()).x)).toBe(Math.round(a.x));

  await page.mouse.move(a.x + a.width - 3, a.y + a.height - 6);
  await page.mouse.down(); await page.mouse.move(a.x + a.width * 0.5, a.y + a.height - 6, { steps: 6 }); await page.mouse.up();
  expect((await box()).width).toBeLessThan(a.width * 0.75);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => Math.round((await box()).width)).toBe(Math.round(a.width));

  await c.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect(clips(page)).toHaveCount(2);
  await page.locator('.arr-lanes').focus();
  await page.keyboard.press('Delete');
  await expect(clips(page)).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(clips(page)).toHaveCount(2);
});

test('recording from an input makes a clip on a new track', async ({ page }) => {
  await page.getByRole('button', { name: 'Record audio' }).click();
  await expect(page.locator('.arr-live')).toBeVisible();
  await page.waitForTimeout(3500);
  await page.getByRole('button', { name: 'Record audio' }).click();
  await expect(clips(page)).toHaveCount(1);
  await expect(page.locator('.arr-head[aria-label="Recording"]')).toBeVisible();
  await expect(page.locator('.arr-clip path')).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(clips(page)).toHaveCount(0);
});
