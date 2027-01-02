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
  await expect(panel(page).getByRole('slider')).toHaveCount(4);
  // Learned on the second of two settings, it is there on the first one too.
  await panel(page).getByRole('button', { name: 'B', exact: true }).click();
  await panel(page).getByRole('button', { name: 'Learn the noise' }).click();
  await expect(page.getByText(/Learned the noise at 0:0[23]\. Its level is -4\d dB/)).toBeVisible({ timeout: 20_000 });
  await expect(panel(page).getByRole('img', { name: 'The noise that was learned, from low to high' })).toBeVisible();
  const learned = async () => (await inserts(page))[0]?.params.n20;
  // It is -160 until the learned one has been written.
  await expect.poll(learned).toBeGreaterThan(-120);
  const level = await learned();
  await panel(page).getByRole('button', { name: 'A', exact: true }).click();
  await expect(panel(page).getByRole('img', { name: 'The noise that was learned, from low to high' })).toBeVisible();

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

test('a macro takes a control, moves it within its range as one step', async ({ page }) => {
  await open(page);
  await add(page, 'Reverb');
  const more = panel(page).getByRole('button', { name: 'More about this effect' });
  await more.click(); await page.getByRole('menuitem', { name: 'Add a control to a macro' }).click();
  await panel(page).getByRole('combobox', { name: 'Control' }).selectOption({ label: 'Mix' });
  await panel(page).getByRole('button', { name: 'Add', exact: true }).click();
  const rack = page.getByRole('list', { name: 'Macros of take' }), knob = rack.getByRole('slider', { name: 'Mix' });
  await expect(knob).toBeVisible();
  await panel(page).getByRole('button', { name: /^At 100%: .*Type a value/ }).click();
  await page.keyboard.type('60'); await page.keyboard.press('Enter');
  await knob.focus(); await page.keyboard.press('End');
  const mix = async () => (await inserts(page))[0]?.params.mix;
  await expect.poll(mix).toBe(60);
  await expect(panel(page).getByRole('slider', { name: 'Mix', exact: true })).toHaveAttribute('aria-valuetext', '60%');
  const before = await knob.getAttribute('aria-valuetext'), box = (await knob.boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + 10); await page.mouse.down(); await page.mouse.move(box.x + 10, box.y + 40, { steps: 5 }); await page.mouse.move(box.x + 10, box.y + 70, { steps: 5 }); await page.mouse.up();
  await expect.poll(mix).toBeLessThan(50);
  await undo(page).click();
  await expect.poll(mix).toBe(60); expect(await knob.getAttribute('aria-valuetext')).toBe(before);
  await rack.getByRole('button', { name: 'More about the macro Mix' }).click(); await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByLabel('Name of the macro').fill('Space'); await page.keyboard.press('Enter');
  await expect(rack.getByRole('slider', { name: 'Space' })).toBeVisible();
  if (shots) { await page.screenshot({ path: `${shots}/macros.png` }); }
  expect(await axe(page, ['.arr-lanes'])).toEqual([]); expect(await weakControls(page)).toEqual([]);
  await expect.poll(async () => { const s = await storedSong<{ strips: Record<string, { macros?: { name: string }[] }> }>(page, { strips: {} }); return Object.values(s.strips).flatMap((x) => x.macros ?? []).map((m) => m.name); }).toEqual(['Space']);
  await page.reload();
  await expect(rack.getByRole('slider', { name: 'Space' })).toBeVisible();
});

test('a chain brings its own macros, and a gate, an expander and a limiter draw their curves', async ({ page }) => {
  await open(page);
  for (const name of ['Gate', 'Expander', 'Limiter']) { await add(page, name); await expect(panel(page).getByRole('img', { name: /^Level that comes out/ })).toBeVisible(); }
  if (shots) await panel(page).screenshot({ path: `${shots}/limiter.png` });
  if (!(await page.locator('.effects-tab').isVisible())) { await page.keyboard.press('b'); await page.getByRole('tab', { name: 'Effects' }).click(); }
  await page.locator('.effects-tab').getByRole('button', { name: /^Clean Studio Vocal/ }).click();
  const rack = page.getByRole('list', { name: 'Macros of take' });
  await expect(rack.getByRole('slider')).toHaveCount(2);
  await expect(rack.getByRole('slider', { name: 'Space' })).toHaveAttribute('aria-valuetext', '50%');
  await rack.getByRole('slider', { name: 'Space' }).focus(); await page.keyboard.press('End');
  await expect.poll(async () => (await inserts(page)).find((i) => i.type === 'reverb')?.params.mix).toBeCloseTo(20, 3);
  await undo(page).click(); await undo(page).click();
  await expect(rack).toHaveCount(0);
});

test('all eight vocal presets are in the selected track and browser preset area and load editable effects', async ({ page }) => {
  await open(page);
  const names = ['Midnight R&B', 'Modern Trap', 'Clean Rap', 'Dreamy Rap', 'Aggressive Rap', 'Telephone Vocal', 'Ad-lib', 'Natural Studio'];
  const rack = page.getByRole('group', { name: 'take', exact: true });
  await rack.getByRole('button', { name: 'Vocal presets for take' }).click();
  const menu = page.getByRole('menu', { name: 'Vocal presets for take' });
  for (const name of names) await expect(menu.getByRole('menuitemcheckbox', { name, exact: true })).toBeVisible();
  await menu.getByRole('menuitemcheckbox', { name: 'Modern Trap', exact: true }).click();
  await expect.poll(async () => (await inserts(page)).find((i) => i.type === 'tune')?.params.strength).toBe(100);
  await expect(page.getByRole('list', { name: 'Macros of take' }).getByRole('slider', { name: 'Space' })).toBeVisible();
  const selected = page.locator('.insp').getByRole('button', { name: 'Vocal presets for take' });
  await expect(selected).toHaveText('Modern Trap');
  await selected.click();
  await expect(menu.getByRole('menuitemcheckbox', { name: 'Modern Trap', exact: true })).toHaveAttribute('aria-checked', 'true');
  await menu.getByRole('menuitemcheckbox', { name: 'Clean Rap', exact: true }).click();
  await expect.poll(async () => (await inserts(page)).map((i) => i.type)).toEqual(['expander', 'eq8', 'compressor', 'deesser', 'reverb']);
  await expect(selected).toHaveText('Clean Rap');
  await undo(page).click();
  await expect(selected).toHaveText('Modern Trap');

  if (!(await page.locator('.effects-tab').isVisible())) { await page.keyboard.press('b'); await page.getByRole('tab', { name: 'Effects' }).click(); }
  const browser = page.locator('.effects-tab');
  await browser.getByRole('searchbox', { name: 'Search effects' }).fill('vocal');
  const presets = browser.getByRole('region', { name: 'Vocal presets' });
  for (const name of names) await expect(presets.locator('button').filter({ has: page.getByText(name, { exact: true }) })).toBeVisible();
  await presets.locator('button').filter({ has: page.getByText('Midnight R&B', { exact: true }) }).click();
  await expect.poll(async () => (await inserts(page)).find((i) => i.type === 'tune')?.params.strength).toBe(55);
  await expect(selected).toHaveText('Midnight R&B');
});

for (const theme of ['light', 'dark'] as const) test(`the new panels can be read and reached, ${theme}`, async ({ page }) => {
  await open(page, theme);
  for (const name of ['Noise reduction', 'Graphic EQ', 'Dynamic EQ']) { await add(page, name); expect(await axe(page, ['.arr-lanes']), name).toEqual([]); expect(await weakControls(page), name).toEqual([]); }
});

test('an echo takes the length of a note at the tempo of the song', async ({ page }, info) => {
  await open(page);
  await add(page, 'Tape delay');
  const note = panel(page).getByRole('combobox', { name: /^Time as a note at \d+ BPM$/ });
  const bpm = Number(/(\d+) BPM/.exec((await note.getAttribute('aria-label'))!)![1]);
  await note.selectOption('1/8 dot');
  await expect.poll(async () => (await inserts(page))[0]?.params.time).toBeCloseTo((60000 / bpm) * 0.75, 0);
  await expect(note).toHaveValue('1/8 dot');
  await page.screenshot({ path: info.outputPath('echo.png') });
  await undo(page).click();
  await expect.poll(async () => (await inserts(page))[0]?.params.time ?? 375).toBe(375);
});
