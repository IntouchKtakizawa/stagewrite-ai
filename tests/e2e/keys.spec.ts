import { expect, test, type Page } from '@playwright/test';
import { axe, openStudio, overflow, weakControls } from './studio';

const sheet = (page: Page) => page.getByRole('dialog', { name: 'Keyboard shortcuts' });
const row = (page: Page, id: string) => sheet(page).locator(`li[data-id="${id}"]`).first();
/** Give a command another key, with the keyboard only once the sheet is open. */
async function choose(page: Page, id: string, combo: string) {
  await page.keyboard.press('?');
  await row(page, id).locator('.keys-key').focus();
  await page.keyboard.press('Enter');
  await expect(sheet(page).getByRole('button', { name: /^Press the new key/ })).toBeFocused();
  await page.keyboard.press(combo);
}
const loop = (page: Page) => page.getByRole('button', { name: 'Loop', exact: true });
const pressed = (page: Page) => loop(page).getAttribute('aria-pressed');

test('a command takes another key, everywhere it is shown, and keeps it', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'chords' });
  await choose(page, 'play.loop', 'Alt+y');
  await expect(sheet(page).getByRole('status')).toContainText('Loop is now');
  await expect(row(page, 'play.loop').locator('kbd')).toHaveText(/Y$/);
  await page.keyboard.press('Escape');
  const was = await pressed(page);
  await page.keyboard.press('l');
  expect(await pressed(page)).toBe(was);
  await page.keyboard.press('Alt+y');
  await expect(loop(page)).not.toHaveAttribute('aria-pressed', was!);
  await expect(loop(page)).toHaveAttribute('title', /Y\)$/);
  await page.getByRole('menuitem', { name: 'Playback' }).click();
  await expect(page.getByRole('menuitemcheckbox', { name: /^Loop/ }).first()).toContainText(/Y$/);
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(loop(page)).toHaveAttribute('title', /Y\)$/);

  // Without a key at all, and then back to the one it came with.
  await page.keyboard.press('?');
  await row(page, 'play.loop').locator('.keys-key').click();
  await sheet(page).getByRole('button', { name: 'Remove the key' }).click();
  await expect(row(page, 'play.loop')).toContainText('No key');
  await expect(loop(page)).toHaveAttribute('title', 'Loop');
  await row(page, 'play.loop').locator('.keys-key').click();
  await sheet(page).getByRole('button', { name: 'Back to L' }).click();
  await page.keyboard.press('Escape');
  const now = await pressed(page);
  await page.keyboard.press('l');
  await expect(loop(page)).not.toHaveAttribute('aria-pressed', now!);
  expect(await page.evaluate(() => localStorage.getItem('sw3:keys'))).toBeNull();
});

test('a clash is named, and the key is moved or shared', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'piano' });
  // Two commands of the whole app: only one of them can have it.
  await choose(page, 'play.loop', 'k');
  await expect(sheet(page).getByRole('alert')).toContainText('K already belongs to Metronome (Everywhere)');
  await expect(sheet(page).getByRole('button', { name: 'Keep both' })).toHaveCount(0);
  await page.keyboard.press('Tab');
  await expect(sheet(page).getByRole('button', { name: 'Use it here only' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(row(page, 'play.metronome')).toContainText('No key');
  await sheet(page).getByRole('button', { name: 'Take back' }).click();
  await expect(row(page, 'play.metronome').locator('kbd')).toHaveText('K');
  await expect(row(page, 'play.loop').locator('kbd')).toHaveText('L');
  await page.keyboard.press('Escape');

  // A key of the piano roll: both can keep it, and the open editor goes first.
  await choose(page, 'play.loop', 'v');
  await expect(sheet(page).getByRole('alert')).toContainText('Select tool (Piano roll)');
  await sheet(page).getByRole('button', { name: 'Keep both' }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Draw tool' }).click();
  const was = await pressed(page);
  await page.keyboard.press('v');
  await expect(page.getByRole('button', { name: 'Select tool' })).toHaveAttribute('aria-pressed', 'true');
  expect(await pressed(page)).toBe(was);
  await page.getByRole('tab', { name: 'Lyrics' }).click();
  await page.keyboard.press('v');
  await expect(loop(page)).not.toHaveAttribute('aria-pressed', was!);
});

test('keys that the browser keeps are refused, and Escape only lets go of the choice', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'chords' });
  await choose(page, 'play.loop', 'F12');
  await expect(sheet(page).getByRole('alert')).toContainText('cannot be used');
  await page.keyboard.press('Shift');
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).getByRole('button', { name: /^Press the new key/ })).toHaveCount(0);
  await expect(row(page, 'play.loop').locator('kbd')).toHaveText('L');
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toBeHidden();
});

test('the timeline and the hints in menus follow', async ({ page }) => {
  await openStudio(page, { mode: 'studio', editor: 'chords' });
  await choose(page, 'song.rename', 'Alt+Shift+Y');
  await page.keyboard.press('Escape');
  await page.locator('.sec-block, [role=gridcell][aria-label*="Verse"], .arr-section').first().click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: /^Rename/ })).toContainText(/Y$/);
  await page.keyboard.press('Escape');
  await choose(page, 'region.all', 'Alt+u');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+i');
  await page.getByLabel('File to import').setInputFiles({ name: 'A.wav', mimeType: 'audio/wav', buffer: silence() });
  await page.getByRole('button', { name: 'This song', exact: true }).click();
  await page.getByRole('button', { name: /^Import( \d+ files)?$/ }).click();
  await expect(page.locator('.arr-clip')).toHaveCount(1);
  await page.getByRole('grid', { name: /^Regions/ }).first().focus();
  const chosen = page.locator('.arr-clip[aria-selected=true], .arr-clip.selected');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+a');
  const before = await chosen.count();
  await page.keyboard.press('Alt+u');
  await expect(chosen).toHaveCount(1);
  expect(before).toBe(0);
});
/** A second of near silence, 16-bit mono. */
function silence() {
  const n = 48000, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(n, 24); b.writeUInt32LE(n * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(i % 200, 44 + i * 2);
  return b;
}

test('the sheet lists every editor, finds commands without a key, and is readable', async ({ page }) => {
  await openStudio(page, { mode: 'learn' });
  await page.keyboard.press('?');
  for (const name of ['Everywhere', 'Song and timeline', 'Chords', 'Piano roll', 'Score', 'Projects']) await expect(sheet(page).getByRole('region', { name, exact: true })).toBeVisible();
  await expect(row(page, 'notes.quantise').locator('kbd')).toHaveText('Q');
  await expect(row(page, 'view.master')).toHaveCount(0);
  await sheet(page).getByRole('searchbox').fill('mastering');
  await expect(row(page, 'view.master')).toContainText('No key');
  await row(page, 'view.master').locator('.keys-key').click();
  await page.keyboard.press('Alt+Shift+M');
  await expect(row(page, 'view.master').locator('kbd')).toHaveCount(1);
  await sheet(page).getByRole('searchbox').fill('');
  for (const theme of ['light', 'dark']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await row(page, 'play.loop').locator('.keys-key').click();
    expect(await axe(page)).toEqual([]);
    expect(await weakControls(page)).toEqual([]);
    await sheet(page).getByRole('button', { name: 'Cancel' }).click();
  }
  await page.setViewportSize({ width: 390, height: 700 });
  expect(await overflow(page)).toBe(0);
  expect(await sheet(page).evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
});
