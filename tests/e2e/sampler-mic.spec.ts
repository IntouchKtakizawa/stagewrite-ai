// The microphone and several files as a start for pads. Chrome's stand-in for a microphone beeps once a second.
import { expect, test, type Page } from '@playwright/test';
import { storedSong } from './song';
import { axe, openStudio, overflow } from './studio';

test.use({ launchOptions: { args: ['--disable-audio-output', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] }, permissions: ['microphone'] });

interface Song { tracks: { name: string; patch: { type: string; sound: string; pads: { note: number; sound: string; name: string }[] } | null }[] }
const patchOf = async (page: Page) => (await storedSong<Song>(page)).tracks.findLast((t) => t.patch)?.patch ?? null;
const pads = async (page: Page) => (await patchOf(page))?.pads.map((p) => `${p.note} ${p.name}`) ?? [];
const start = (page: Page) => openStudio(page, { mode: 'studio', editor: 'sampler', pane: 'editor' });
async function record(page: Page, name: string, ms = 1300) {
  await page.getByRole('button', { name, exact: true }).click();
  const answer = page.getByRole('dialog').getByRole('button', { name: 'Record', exact: true });
  if (await answer.isVisible()) await answer.click();
  await expect(page.getByRole('button', { name: 'Stop recording' })).toBeVisible();
  await page.waitForTimeout(ms);
  await page.getByRole('button', { name: 'Stop recording' }).click();
}

test('the microphone goes onto an empty pad, and never over a sound without a question', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Empty pads' }).click();
  await page.getByRole('button', { name: 'Pad 3, empty' }).click();
  await record(page, 'Record pad 3');
  await expect(page.getByRole('button', { name: 'Pad 3, Microphone 1' })).toBeVisible();
  await expect.poll(() => pads(page)).toEqual(['38 Microphone 1']);
  expect(await axe(page)).toEqual([]);

  // The same pad again: asked first, and Cancel leaves everything as it is.
  await page.getByRole('button', { name: 'Record pad 3', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('takes its place on the pad');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Stop recording' })).toHaveCount(0);
  // Longer than the first: two takes of the stand-in can be the same to the last sample, and are then one file.
  await record(page, 'Record pad 3', 2600);
  await expect.poll(() => pads(page)).toEqual(['38 Microphone 2']);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => pads(page)).toEqual(['38 Microphone 1']);

  // Leaving the editor stops the microphone, and what was recorded is kept.
  await page.getByRole('button', { name: 'Pad 4, empty' }).click();
  await page.getByRole('button', { name: 'Record pad 4', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Stop recording' })).toBeVisible();
  await page.waitForTimeout(1300);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Digit1');
  await expect(page.getByRole('region', { name: 'Pads editor' })).toHaveCount(0);
  await expect.poll(async () => (await pads(page)).length).toBe(2);
});

test('the microphone starts an instrument, and changes the sound of one', async ({ page }) => {
  await start(page);
  await record(page, 'Record the microphone');
  await expect(page.getByRole('heading', { name: 'Microphone 1.wav' })).toBeVisible();
  await page.getByRole('button', { name: 'Play over the keyboard' }).click();
  await expect(page.getByRole('region', { name: 'Sampler editor' })).toBeVisible();
  const first = (await patchOf(page))?.sound;
  await record(page, 'Record a new sound', 2600);
  await expect.poll(async () => { const s = (await patchOf(page))?.sound; return !!s && s !== first; }).toBe(true);
});

test('three files make one track with three pads, in one step, on a phone too', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page);
  const tone = (hz: number) => { const n = 11025, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(44100, 24); b.writeUInt32LE(88200, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(9000 * Math.sin((2 * Math.PI * hz * i) / 44100)), 44 + i * 2); return b; };
  await page.getByLabel('Choose a file: audio file').setInputFiles([['Kick', 60], ['Snare', 200], ['Hat', 4000]].map(([n, hz]) => ({ name: `${n}.wav`, mimeType: 'audio/wav', buffer: tone(Number(hz)) })));
  await expect(page.getByRole('button', { name: 'Pad 2, Snare' })).toBeVisible();
  await expect.poll(() => pads(page)).toEqual(['36 Kick', '37 Snare', '38 Hat']);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Undo' }).first().click();
  await expect.poll(() => patchOf(page)).toBeNull();
});
