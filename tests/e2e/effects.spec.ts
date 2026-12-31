// The effects of version 5 as somebody uses them, in the built app.
import { expect, test, type Page } from '@playwright/test';
import { storedSong } from './song';
import { axe, openStudio, weakControls } from './studio';

test.use({ launchOptions: { args: ['--disable-audio-output', '--autoplay-policy=no-user-gesture-required'] } });

interface Insert { type: string; params: Record<string, number> }
interface Song { strips: Record<string, { inserts: Insert[] }> }
const inserts = async (page: Page) => Object.values((await storedSong<Song>(page, { strips: {} })).strips ?? {}).flatMap((s) => s.inserts);
const panel = (page: Page) => page.locator('.fx-panel');
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true }).first();
const shots = process.env.SHOTS;

/** Hiss all along, and a tone over it that rests from 2 to 3 s. */
function take(): Buffer {
  const rate = 48000, n = rate * 4, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  let seed = 11;
  for (let i = 0; i < n; i++) { seed = (seed * 16807) % 2147483647; b.writeInt16LE(Math.round(300 * (seed / 1073741823.5 - 1) + (i >= 2 * rate && i < 3 * rate ? 0 : 8000 * Math.sin((2 * Math.PI * 220 * i) / rate))), 44 + i * 2); }
  return b;
}
async function open(page: Page, theme: 'light' | 'dark' = 'light') {
  await openStudio(page, { mode: 'studio', editor: 'mixer', inspectorOpen: true, split: 0.45 }, theme);
  await page.keyboard.press('ControlOrMeta+i');
  await page.getByLabel('File to import').setInputFiles({ name: 'take.wav', mimeType: 'audio/wav', buffer: take() });
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add an effect to take' })).toBeVisible();
}
async function add(page: Page, effect: string) {
  await page.getByRole('button', { name: 'Add an effect to take' }).click();
  await page.getByRole('combobox', { name: 'Search effects' }).or(page.getByRole('searchbox', { name: 'Search effects' })).last().fill(effect);
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('heading', { name: effect })).toBeVisible();
}

test('the noise of a track is learned with one button, and presets, undo and a reload keep it', async ({ page }) => {
  await open(page);
  await add(page, 'Noise reduction');
  await expect(panel(page).getByText('No noise learned yet')).toBeVisible();
  await expect(panel(page).getByRole('slider')).toHaveCount(3);
  await panel(page).getByRole('button', { name: 'Learn the noise' }).click();
  await expect(page.getByText(/Learned the noise at 0:0[23]\. Its level is -4\d dB/)).toBeVisible({ timeout: 20_000 });
  await expect(panel(page).getByRole('img', { name: 'The noise that was learned, from low to high' })).toBeVisible();
  const learned = async () => (await inserts(page))[0]?.params.n20;
  // It is -160 until the learned one has been written.
  await expect.poll(learned).toBeGreaterThan(-120);
  const level = await learned();

  await panel(page).getByRole('button', { name: /^Presets/ }).click();
  await page.getByRole('menuitem', { name: 'Strong' }).or(page.getByRole('menuitemcheckbox', { name: 'Strong' })).click();
  await expect(panel(page).getByRole('button', { name: 'Presets: Strong' })).toBeVisible();
  await expect.poll(async () => (await inserts(page))[0]?.params.reduce).toBe(22);
  expect(await learned()).toBe(level);
  if (shots) await panel(page).screenshot({ path: `${shots}/denoise.png` });
  await undo(page).click();
  await expect.poll(async () => (await inserts(page))[0]?.params.reduce).toBe(9);
  expect(await learned()).toBe(level);
  await page.reload();
  expect(await learned()).toBe(level);
});

test('a band of the graphic equaliser is dragged only up and down, as one step', async ({ page }) => {
  await open(page);
  await add(page, 'Graphic EQ');
  const slider = panel(page).getByRole('slider', { name: '1 kHz', exact: true });
  await expect(slider).toHaveAttribute('aria-valuetext', '0.0 dB');
  const handle = panel(page).locator('.handle').nth(5), box = (await handle.locator('circle').last().boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 20, y - 15, { steps: 4 }); await page.mouse.move(x + 40, y - 30, { steps: 4 }); await page.mouse.up();
  await expect(slider).not.toHaveAttribute('aria-valuetext', '0.0 dB');
  await expect(panel(page).getByRole('slider', { name: '2 kHz', exact: true })).toHaveAttribute('aria-valuetext', '0.0 dB');
  const after = (await handle.locator('circle').last().boundingBox())!;
  expect(Math.abs(after.x - box.x)).toBeLessThan(1); expect(after.y).toBeLessThan(box.y - 20);
  if (shots) await panel(page).screenshot({ path: `${shots}/graphic.png` });
  await undo(page).click();
  await expect(slider).toHaveAttribute('aria-valuetext', '0.0 dB');
});

test('the dynamic equaliser shows a band at a time and draws where the bands are while the song plays', async ({ page }) => {
  await open(page);
  await add(page, 'Dynamic EQ');
  await expect(panel(page).getByRole('group', { name: 'Band', exact: true }).getByRole('button').filter({ hasText: /^\d$/ })).toHaveCount(4);
  await expect(panel(page).getByRole('switch', { name: 'On' })).toBeVisible();
  await panel(page).getByRole('group', { name: 'Band', exact: true }).first().getByRole('button', { name: '2' }).click();
  for (const [name, value] of [['Frequency', '220'], ['Move by', '-12'], ['Threshold', '-50']]) {
    await panel(page).getByRole('button', { name: new RegExp(`^${name}: .*Type a value`) }).click();
    await page.keyboard.type(value); await page.keyboard.press('Enter');
  }
  const live = panel(page).locator('path.curve:not(.still)');
  await expect(live).not.toHaveAttribute('d', /M/);
  await page.keyboard.press('Space');
  await expect(live).toHaveAttribute('d', /^M/, { timeout: 15_000 });
  if (shots) await panel(page).screenshot({ path: `${shots}/dynamic.png` });
  await page.keyboard.press('Space');
});

for (const theme of ['light', 'dark'] as const) test(`the new panels can be read and reached, ${theme}`, async ({ page }) => {
  await open(page, theme);
  for (const name of ['Noise reduction', 'Graphic EQ', 'Dynamic EQ']) { await add(page, name); expect(await axe(page, ['.arr-lanes']), name).toEqual([]); expect(await weakControls(page), name).toEqual([]); }
});
